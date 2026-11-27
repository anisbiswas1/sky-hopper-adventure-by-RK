import { Game } from "./core/Game.js";

function bootstrap() {
  const game = new Game();
  game.init().catch((err) => {
    console.error("Fatal boot error:", err);
    const txt = document.getElementById("loaderText");
    if (txt) txt.textContent = "Failed to initialize 3D engine. Please refresh.";
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrap);
} else {
  bootstrap();
}

