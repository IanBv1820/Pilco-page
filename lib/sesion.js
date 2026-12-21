const COOKIE = "pp_cargador", DIAS = 30;
const enc = new TextEncoder();

async function firma(clave, msg){
  const k = await crypto.subtle.importKey("raw", enc.encode(clave), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return [...new Uint8Array(s)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function igual(a, b){ if(a.length !== b.length) return false; let x = 0; for(let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }

export function json(data, status = 200, extra = {}){
  return new Response(JSON.stringify(data), {status, headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra}});
}
export async function crearSesion(env){
  const hasta = Date.now() + DIAS * 864e5, msg = "v1." + hasta;
  const v = msg + "." + await firma(env.CLAVE_CARGADOR, msg);
  return COOKIE + "=" + v + "; Path=/; Max-Age=" + DIAS * 86400 + "; HttpOnly; Secure; SameSite=Strict";
}
export function cerrarSesion(){ return COOKIE + "=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict"; }
export async function sesionValida(req, env){
  if(!env.CLAVE_CARGADOR) return false;
  const c = (req.headers.get("cookie") || "").split(/;\s*/).find(x => x.startsWith(COOKIE + "="));
  if(!c) return false;
  const v = c.slice(COOKIE.length + 1), i = v.lastIndexOf(".");
  if(i < 0) return false;
  const msg = v.slice(0, i), hasta = +msg.split(".")[1];
  if(!(hasta > Date.now())) return false;
  return igual(v.slice(i + 1), await firma(env.CLAVE_CARGADOR, msg));
}
export async function claveCorrecta(env, clave){
  if(!env.CLAVE_CARGADOR || typeof clave !== "string") return false;
  const [a, b] = await Promise.all([firma("x", clave), firma("x", env.CLAVE_CARGADOR)]);
  return igual(a, b);
}

/* crea la tabla la primera vez (así no hay que correr SQL a mano en Cloudflare) */
let listo = false;
export async function asegurarTabla(db){
  if(listo) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS fams (id TEXT PRIMARY KEY, doc TEXT NOT NULL, pub TEXT, orden INTEGER, publicado TEXT)").run();
  listo = true;
}

/* Límite de intentos de clave (contra quien prueba claves una tras otra):
   - 5 claves equivocadas desde la misma conexión → esa conexión espera 15 minutos
   - 30 claves equivocadas en total en una hora (de cualquier lado) → nadie puede entrar con clave por esa hora
     (quien ya tiene la sesión abierta en su dispositivo sigue entrando normal)
   El intento se cuenta ANTES de revisar la clave, así no sirve mandar muchos a la vez. */
const MAX_IP = 5, VENTANA_IP = 15 * 60e3, MAX_TODOS = 30, VENTANA_TODOS = 60 * 60e3;
let listoIntentos = false;
async function tablaIntentos(db){
  if(listoIntentos) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS intentos (clave TEXT PRIMARY KEY, n INTEGER NOT NULL, desde INTEGER NOT NULL)").run();
  listoIntentos = true;
}
function sumar(db, clave, ahora, ventana){
  return db.prepare(
    "INSERT INTO intentos (clave, n, desde) VALUES (?1, 1, ?2) ON CONFLICT(clave) DO UPDATE SET " +
    "n = CASE WHEN ?2 - desde > ?3 THEN 1 ELSE n + 1 END, desde = CASE WHEN ?2 - desde > ?3 THEN ?2 ELSE desde END RETURNING n, desde"
  ).bind(clave, ahora, ventana);
}
/* devuelve {ok:true} o {ok:false, minutos} si hay que esperar */
export async function contarIntento(db, request){
  if(!db) return {ok: true};
  await tablaIntentos(db);
  const ip = "ip:" + (request.headers.get("cf-connecting-ip") || "?"), ahora = Date.now();
  const rIp = await sumar(db, ip, ahora, VENTANA_IP).first();
  if(rIp.n > MAX_IP) return {ok: false, minutos: Math.ceil((rIp.desde + VENTANA_IP - ahora) / 60e3)};
  /* al total solo suman las conexiones que todavía no están bloqueadas */
  const rTodos = await sumar(db, "*", ahora, VENTANA_TODOS).first();
  if(rTodos.n > MAX_TODOS) return {ok: false, minutos: Math.ceil((rTodos.desde + VENTANA_TODOS - ahora) / 60e3)};
  return {ok: true};
}
/* clave correcta: se borra el contador de esa conexión, se descuenta del total y se limpian registros viejos */
export async function intentoBueno(db, request){
  if(!db) return;
  const ip = "ip:" + (request.headers.get("cf-connecting-ip") || "?");
  await db.batch([
    db.prepare("DELETE FROM intentos WHERE clave = ?1").bind(ip),
    db.prepare("UPDATE intentos SET n = MAX(n - 1, 0) WHERE clave = '*'"),
    db.prepare("DELETE FROM intentos WHERE clave <> '*' AND desde < ?1").bind(Date.now() - 864e5)
  ]);
}
