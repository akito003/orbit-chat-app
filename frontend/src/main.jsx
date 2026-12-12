import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import AppRoot from "./components/AppRoot.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AppRoot />
  </StrictMode>
);
