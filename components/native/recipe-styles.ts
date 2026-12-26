// The design's visual recipe, as data: the tokens the site's CSS variables
// carry in app/globals.css. Kept here so every page, the chrome and the tool
// read their colours, type and motion from one named place.
export const recipe = {
  // The signal field: near-black hardware-panel ground for the tool's stage.
  ink: "#16181c",
  // Paper surfaces the reading sections sit on.
  paper: "#f4f1ea",
  paperRaised: "#fbfaf6",
  // The one signal colour: recording orange, carried by the pads and the
  // primary action. A cool slate-blue answers it for links and quiet fills.
  accent: "#f0522f",
  accentDeep: "#c93d1e",
  secondary: "#24506e",
  fonts: {
    display: "'Archivo Black', system-ui, sans-serif",
    text: "'Inter', system-ui, sans-serif",
  },
  radius: { control: "8px", panel: "14px", pad: "10px" },
  motion: "160ms cubic-bezier(0.2, 0, 0.2, 1)",
} as const;

/** The recipe as CSS, for renderers that inline it (prebuild cards, not-found). */
export const recipeStyles = `
:root{--background:#16181c;--surface:#f4f1ea;--surface-alt:#e7e2d7;--text-on-dark:#f4f1ea;--text:var(--text-on-dark);--text-muted:color-mix(in srgb,var(--text) 62%,var(--background));--text-ink:#191b20;--muted-ink:#6b6a64;--muted-ink-deep:#57564f;--accent:#d03d1e;--accent-bright:#f0522f;--accent-deep:#b8341a;--accent-ink:#ffffff;--on-accent:#ffffff;--secondary:#24506e;--line:#3a3f47;--radius:14px;--radius-control:8px}
body{font-family:'Inter',system-ui,sans-serif;color:var(--text);background:var(--background)}
h1,h2,.sb-display{font-family:'Archivo Black',system-ui,sans-serif}
`;
