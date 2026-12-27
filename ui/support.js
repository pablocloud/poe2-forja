// Donativos y avisos de fallos. Las direcciones tienen que estar también en src-tauri/capabilities/default.json.
import { t } from "./i18n.js";

const DONATE = "https://www.paypal.com/paypalme/PabloVerdugo168";
const DISCORD = "https://discord.com/channels/@me"; // un usuario de Discord no tiene enlace propio: se copia el nombre
const DISCORD_USER = "mundosvt";

const $ = (id) => document.getElementById(id);
const open = (url) => window.__TAURI__.opener.openUrl(url);

export function startSupport() {
  $("contactUser").textContent = DISCORD_USER;
  $("donate").addEventListener("click", () => open(DONATE));
  $("report").addEventListener("click", () => { $("contactStatus").textContent = ""; $("contact").showModal(); });
  $("contactCopy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(DISCORD_USER); $("contactStatus").textContent = t("Usuario copiado"); }
    catch { $("contactStatus").textContent = t("No se ha podido copiar. Escríbelo a mano: {0}", DISCORD_USER); }
  });
  $("contactOpen").addEventListener("click", () => open(DISCORD));
  $("contactClose").addEventListener("click", () => $("contact").close());
}
