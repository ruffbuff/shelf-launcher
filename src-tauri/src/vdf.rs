//! Minimal parsers for Valve's KeyValues formats:
//! - text VDF (libraryfolders.vdf, appmanifest_*.acf, localconfig.vdf, loginusers.vdf)
//! - binary KV used inside appcache/appinfo.vdf (v28 and v29)

#[derive(Debug, Clone)]
pub enum Node {
    Str(String),
    Int(i64),
    Float(f32),
    Obj(Vec<(String, Node)>),
}

impl Node {
    /// Case-insensitive child lookup.
    pub fn get(&self, key: &str) -> Option<&Node> {
        match self {
            Node::Obj(items) => items
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case(key))
                .map(|(_, v)| v),
            _ => None,
        }
    }

    pub fn path(&self, keys: &[&str]) -> Option<&Node> {
        keys.iter().try_fold(self, |n, k| n.get(k))
    }

    pub fn entries(&self) -> &[(String, Node)] {
        match self {
            Node::Obj(items) => items,
            _ => &[],
        }
    }

    pub fn as_str(&self) -> Option<String> {
        match self {
            Node::Str(s) => Some(s.clone()),
            Node::Int(i) => Some(i.to_string()),
            Node::Float(f) => Some(f.to_string()),
            Node::Obj(_) => None,
        }
    }

    pub fn as_i64(&self) -> Option<i64> {
        match self {
            Node::Str(s) => s.trim().parse().ok(),
            Node::Int(i) => Some(*i),
            Node::Float(f) => Some(*f as i64),
            Node::Obj(_) => None,
        }
    }

    pub fn str_at(&self, keys: &[&str]) -> Option<String> {
        self.path(keys).and_then(|n| n.as_str())
    }

    pub fn i64_at(&self, keys: &[&str]) -> Option<i64> {
        self.path(keys).and_then(|n| n.as_i64())
    }
}

// ---------------------------------------------------------------- text VDF

pub fn parse_text(src: &str) -> Node {
    let mut tokens = Tokenizer {
        chars: src.chars().peekable(),
    };
    Node::Obj(parse_text_obj(&mut tokens))
}

enum Tok {
    Str(String),
    Open,
    Close,
}

struct Tokenizer<'a> {
    chars: std::iter::Peekable<std::str::Chars<'a>>,
}

impl Tokenizer<'_> {
    fn next(&mut self) -> Option<Tok> {
        loop {
            let c = *self.chars.peek()?;
            if c.is_whitespace() {
                self.chars.next();
            } else if c == '/' {
                // line comment
                self.chars.next();
                if self.chars.peek() == Some(&'/') {
                    for c in self.chars.by_ref() {
                        if c == '\n' {
                            break;
                        }
                    }
                }
            } else if c == '[' {
                // conditional like [$WIN32] – skip
                for c in self.chars.by_ref() {
                    if c == ']' {
                        break;
                    }
                }
            } else {
                break;
            }
        }
        let c = self.chars.next()?;
        match c {
            '{' => Some(Tok::Open),
            '}' => Some(Tok::Close),
            '"' => {
                let mut s = String::new();
                while let Some(c) = self.chars.next() {
                    match c {
                        '\\' => match self.chars.next() {
                            Some('n') => s.push('\n'),
                            Some('t') => s.push('\t'),
                            Some(o) => s.push(o),
                            None => break,
                        },
                        '"' => break,
                        o => s.push(o),
                    }
                }
                Some(Tok::Str(s))
            }
            first => {
                let mut s = String::from(first);
                while let Some(&c) = self.chars.peek() {
                    if c.is_whitespace() || c == '{' || c == '}' || c == '"' {
                        break;
                    }
                    s.push(c);
                    self.chars.next();
                }
                Some(Tok::Str(s))
            }
        }
    }
}

fn parse_text_obj(t: &mut Tokenizer) -> Vec<(String, Node)> {
    let mut items = Vec::new();
    while let Some(tok) = t.next() {
        let key = match tok {
            Tok::Str(s) => s,
            Tok::Close => break,
            Tok::Open => continue,
        };
        match t.next() {
            Some(Tok::Str(v)) => items.push((key, Node::Str(v))),
            Some(Tok::Open) => {
                let child = parse_text_obj(t);
                items.push((key, Node::Obj(child)));
            }
            Some(Tok::Close) | None => break,
        }
    }
    items
}

// -------------------------------------------------------------- binary KV

pub struct BinReader<'a> {
    pub data: &'a [u8],
    pub pos: usize,
    pub strings: Option<Vec<String>>,
}

impl<'a> BinReader<'a> {
    pub fn u8(&mut self) -> Option<u8> {
        let b = *self.data.get(self.pos)?;
        self.pos += 1;
        Some(b)
    }
    pub fn u32(&mut self) -> Option<u32> {
        let b = self.data.get(self.pos..self.pos + 4)?;
        self.pos += 4;
        Some(u32::from_le_bytes(b.try_into().ok()?))
    }
    pub fn u64(&mut self) -> Option<u64> {
        let b = self.data.get(self.pos..self.pos + 8)?;
        self.pos += 8;
        Some(u64::from_le_bytes(b.try_into().ok()?))
    }
    pub fn cstr(&mut self) -> Option<String> {
        let rest = self.data.get(self.pos..)?;
        let end = rest.iter().position(|&b| b == 0)?;
        let s = String::from_utf8_lossy(&rest[..end]).into_owned();
        self.pos += end + 1;
        Some(s)
    }
    fn wstr(&mut self) -> Option<String> {
        let mut units = Vec::new();
        loop {
            let b = self.data.get(self.pos..self.pos + 2)?;
            self.pos += 2;
            let u = u16::from_le_bytes([b[0], b[1]]);
            if u == 0 {
                break;
            }
            units.push(u);
        }
        Some(String::from_utf16_lossy(&units))
    }
    fn key(&mut self) -> Option<String> {
        if self.strings.is_some() {
            let idx = self.u32()? as usize;
            let table = self.strings.as_ref()?;
            Some(table.get(idx).cloned().unwrap_or_default())
        } else {
            self.cstr()
        }
    }

    /// Parses binary KV pairs until an end marker.
    pub fn obj(&mut self) -> Option<Vec<(String, Node)>> {
        let mut items = Vec::new();
        loop {
            let ty = self.u8()?;
            if ty == 0x08 || ty == 0x0B {
                return Some(items);
            }
            let key = self.key()?;
            let val = match ty {
                0x00 => Node::Obj(self.obj()?),
                0x01 => Node::Str(self.cstr()?),
                0x02 | 0x04 | 0x06 => Node::Int(self.u32()? as i32 as i64),
                0x03 => Node::Float(f32::from_bits(self.u32()?)),
                0x05 => Node::Str(self.wstr()?),
                0x07 => Node::Int(self.u64()? as i64),
                0x0A => Node::Int(self.u64()? as i64),
                _ => return None,
            };
            items.push((key, val));
        }
    }
}
