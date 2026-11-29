import { createFileRoute } from "@tanstack/react-router";

const TITLE = "DFS — Dantas Flight Simulator";
const DESCRIPTION =
  "Simulador de voo 3D em mundo aberto no navegador: decole de aeroportos brasileiros com Cessna 172 e Piper Meridian.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      {
        name: "viewport",
        content:
          "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover",
      },
      { name: "theme-color", content: "#0b1020" },
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

// The simulator is a classic multi-script page kept intact in public/sim; it runs in a
// full-screen frame so its global scripts and styles stay isolated from the React shell.
function Index() {
  return (
    <main className="fixed inset-0 bg-black">
      <h1 className="sr-only">{TITLE}</h1>
      <iframe
        src="/sim/index.html"
        title={TITLE}
        className="block h-full w-full border-0"
        allow="fullscreen; autoplay; microphone; gamepad; accelerometer; gyroscope; screen-wake-lock"
      />
    </main>
  );
}
