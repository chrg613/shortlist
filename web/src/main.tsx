import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Beta } from "./Beta";
import { App } from "./App";
import "./styles/index.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element not found");
}

createRoot(rootElement).render(
  <StrictMode>
    {document.querySelector("meta[name=shortlist-hosted]")?<Beta/>:<App/>}
  </StrictMode>,
);
