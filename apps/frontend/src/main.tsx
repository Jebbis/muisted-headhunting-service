import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route, Link } from "react-router-dom";
import { Placeholder } from "./pages/Placeholder.js";

function App(): React.JSX.Element {
  return (
    <BrowserRouter>
      <div style={{ fontFamily: "system-ui, sans-serif", padding: "1.5rem" }}>
        <nav style={{ marginBottom: "1rem" }}>
          <Link to="/">WCL Guild Dashboard</Link>
        </nav>
        <Routes>
          <Route path="/" element={<Placeholder />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
