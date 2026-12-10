import type { MetadataRoute } from "next";

/** Lets staff add the app to a phone's home screen, where it opens full screen like an installed app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Gold Desk",
    short_name: "Gold Desk",
    description: "Tickets, payout rates and records for buying gold.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#fafaf9",
    theme_color: "#ffffff",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
