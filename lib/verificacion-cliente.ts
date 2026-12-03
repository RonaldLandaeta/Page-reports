/**
 * Verificación TOTP recordada durante la sesión del navegador. El token sigue
 * siendo el mismo que firma el servidor: aquí solo se guarda (sessionStorage)
 * para no pedir el código en cada acción. Vive hasta que vence el token o se
 * cierra la pestaña.
 */

export interface VerificacionSesion {
  correo: string;
  ci: string;
  token: string;
}

const CLAVE = "reportes:verificacion-sesion";

/** Lee la expiración del token firmado (no valida la firma en el cliente). */
export function tokenVigente(token: string): boolean {
  try {
    const [cuerpo] = token.split(".");
    if (!cuerpo) return false;

    const base64 = cuerpo.replace(/-/g, "+").replace(/_/g, "/");
    const relleno = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const payload = JSON.parse(atob(relleno)) as { e?: unknown };

    return typeof payload.e === "number" && payload.e * 1000 > Date.now();
  } catch {
    return false;
  }
}

export function leerVerificacionSesion(): VerificacionSesion | null {
  if (typeof window === "undefined") return null;

  try {
    const crudo = window.sessionStorage.getItem(CLAVE);
    if (!crudo) return null;

    const datos: unknown = JSON.parse(crudo);

    if (typeof datos !== "object" || datos === null) return null;

    const { correo, ci, token } = datos as Partial<VerificacionSesion>;

    if (
      typeof correo !== "string" ||
      typeof ci !== "string" ||
      typeof token !== "string"
    ) {
      return null;
    }

    if (!tokenVigente(token)) {
      window.sessionStorage.removeItem(CLAVE);
      return null;
    }

    return { correo, ci, token };
  } catch {
    return null;
  }
}

export function guardarVerificacionSesion(
  verificacion: VerificacionSesion,
): void {
  if (typeof window === "undefined") return;

  try {
    window.sessionStorage.setItem(CLAVE, JSON.stringify(verificacion));
  } catch {
    // Si el navegador bloquea el almacenamiento, la verificación sigue
    // funcionando dentro de la página actual.
  }
}

export function olvidarVerificacionSesion(): void {
  if (typeof window === "undefined") return;

  try {
    window.sessionStorage.removeItem(CLAVE);
  } catch {
    // Nada que limpiar si el almacenamiento no está disponible.
  }
}

/** Verificación guardada que corresponde exactamente a esa cédula y correo. */
export function verificacionPara(
  correo: string,
  ci: string,
): VerificacionSesion | null {
  const verificacion = leerVerificacionSesion();
  if (!verificacion) return null;

  return verificacion.correo === correo.trim().toLowerCase() &&
    verificacion.ci === ci.trim()
    ? verificacion
    : null;
}
