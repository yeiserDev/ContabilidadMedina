import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // googleapis usa módulos de Node: no debe empaquetarse, sino resolverse
  // como externo en el servidor.
  serverExternalPackages: ["googleapis"],
  // La app actual vive en public/index.html y se sirve en la raíz "/".
  // El backend son las rutas bajo app/api/*.
  async rewrites() {
    return [{ source: "/", destination: "/index.html" }];
  },
  // Los atajos se descargan, no se muestran: abiertos dentro de la app, el iPhone los
  // tomaba por páginas web («Guardar gasto.shortcut.html») y Atajos no podía abrirlos.
  async headers() {
    const shortcut = (disposition: string) => [
      { key: "Content-Type", value: "application/octet-stream" },
      { key: "Content-Disposition", value: disposition },
      { key: "X-Content-Type-Options", value: "nosniff" },
    ];
    return [
      { source: "/:file(.+\\.shortcut)", headers: shortcut("attachment") },
      { source: "/Guardar(\\s|%20)gasto.shortcut", headers: shortcut('attachment; filename="Guardar gasto.shortcut"') },
    ];
  },
};

export default nextConfig;
