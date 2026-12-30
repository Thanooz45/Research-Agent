import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import "./styles/app.css";
import { Workspace } from "./components/Workspace";
import { LandingPage } from "./components/LandingPage";

function App() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const update = () => setPath(window.location.pathname);
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  const match = path.match(/^\/threads\/([^/]+)\/?$/);
  if (path === "/" || path === "") {
    return <LandingPage onLaunch={() => {
      window.history.pushState({}, "", "/app");
      setPath("/app");
    }} />;
  }
  return <Workspace key={match?.[1] ?? "app"} initialThreadId={match ? decodeURIComponent(match[1]) : ""} />;
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
