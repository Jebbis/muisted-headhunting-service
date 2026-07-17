import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import "./index.css";
import { Layout } from "./Layout";
import { GuildList } from "./pages/GuildList";
import { GuildDetail } from "./pages/GuildDetail";
import { PlayerDetail } from "./pages/PlayerDetail";
import { Leaderboards } from "./pages/Leaderboards";

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <GuildList /> },
      { path: "/guilds/:id", element: <GuildDetail /> },
      { path: "/players/:id", element: <PlayerDetail /> },
      { path: "/leaderboards", element: <Leaderboards /> },
    ],
  },
]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
