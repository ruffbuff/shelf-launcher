import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/onest";
import "./styles.css";
import App from "./App";
import { I18nProvider } from "./lib/i18n";
import { SettingsProvider } from "./lib/settings";
import { loadStore } from "./lib/store";

// favorites and settings are read once, before anything renders
loadStore().then(() => {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <I18nProvider>
        <SettingsProvider>
          <App />
        </SettingsProvider>
      </I18nProvider>
    </React.StrictMode>,
  );
});
