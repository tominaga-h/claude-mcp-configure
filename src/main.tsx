import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { SettingsWindow } from "./ui/SettingsWindow";
import "./index.css";

if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) {
  const { installBrowserMock } = await import("./dev/browserMock");
  installBrowserMock();
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {/* 設定のウィンドウは同じ index.html を ?view=settings で開く */}
    {new URLSearchParams(location.search).get("view") === "settings" ? <SettingsWindow /> : <App />}
  </React.StrictMode>,
);
