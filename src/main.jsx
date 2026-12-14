import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import PortalAutoUpdate from "./components/Common/PortalAutoUpdate.jsx";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
    <PortalAutoUpdate />
  </React.StrictMode>
);
