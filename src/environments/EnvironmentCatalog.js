/**
 * 6 distinct 3D environment themes that smoothly progress as distance increases,
 * plus a dedicated Space Dimension theme during Rocket Bonus Mode.
 */
export const ENVIRONMENT_THEMES = [
  {
    id: "green-valley",
    name: "Green Valley",
    minDistance: 0,
    sky: "#3b76d8",
    fog: "#6aa8f8",
    ground: "#2fb865",
    groundAccent: "#6de698",
    mountain: "#2c4c7e",
    hemiSky: "#cbe8ff",
    hemiGround: "#2d5a3e",
    dirColor: "#fff6e3",
    obstacleColor: "#ff4f6d",
  },
  {
    id: "fantasy-forest",
    name: "Fantasy Forest",
    minDistance: 250,
    sky: "#285866",
    fog: "#3f7d85",
    ground: "#1e8e68",
    groundAccent: "#56e3b8",
    mountain: "#1d3d4a",
    hemiSky: "#a7f3d0",
    hemiGround: "#134e4a",
    dirColor: "#fde68a",
    obstacleColor: "#f43f5e",
  },
  {
    id: "desert-run",
    name: "Desert Run",
    minDistance: 500,
    sky: "#d97742",
    fog: "#f5a962",
    ground: "#d4944a",
    groundAccent: "#f5c478",
    mountain: "#8c4a27",
    hemiSky: "#fed7aa",
    hemiGround: "#7c2d12",
    dirColor: "#fffbeb",
    obstacleColor: "#dc2626",
  },
  {
    id: "snow-mountain",
    name: "Snow Mountain",
    minDistance: 800,
    sky: "#4b7bb8",
    fog: "#9ec5f0",
    ground: "#e2effc",
    groundAccent: "#ffffff",
    mountain: "#6482a8",
    hemiSky: "#e0f2fe",
    hemiGround: "#475569",
    dirColor: "#f8fafc",
    obstacleColor: "#e11d48",
  },
  {
    id: "neon-cyber",
    name: "Neon Cyber World",
    minDistance: 1150,
    sky: "#150e38",
    fog: "#2a165e",
    ground: "#1e1b4b",
    groundAccent: "#22d3ee",
    mountain: "#311068",
    hemiSky: "#c084fc",
    hemiGround: "#0f172a",
    dirColor: "#38bdf8",
    obstacleColor: "#ff2a85",
  },
  {
    id: "space-dimension",
    name: "Space Dimension",
    minDistance: 1550,
    sky: "#090a1f",
    fog: "#15173d",
    ground: "#241b57",
    groundAccent: "#a855f7",
    mountain: "#1b1442",
    hemiSky: "#a855f7",
    hemiGround: "#090a1f",
    dirColor: "#e9d5ff",
    obstacleColor: "#fb7185",
  },
];

export function getThemeForDistance(distance) {
  let chosen = ENVIRONMENT_THEMES[0];
  for (const theme of ENVIRONMENT_THEMES) {
    if (distance >= theme.minDistance) {
      chosen = theme;
    }
  }
  return chosen;
}

