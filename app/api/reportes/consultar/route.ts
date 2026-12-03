import { hashIp, ipDelCliente } from "@/lib/api/ip";
import {
  leerCuerpo,
  respuestaError,
  respuestaOk,
  texto,
} from "@/lib/api/respuestas";
import {
  consultasBloqueadas,
  registrarConsultaFallida,
} from "@/lib/supabase/consultas";
import { buscarReportesEnDb } from "@/lib/supabase/reportes";
import {
  esCedulaValida,
  esCorreoInstitucional,
  esCorreoValido,
  mensajeCorreoInstitucional,
} from "@/lib/validaciones";
import { verificarTokenVerificacion } from "@/lib/verificacion-servidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const cuerpo = await leerCuerpo(request);

  if (!cuerpo) {
    return respuestaError("validacion", "El cuerpo de la solicitud es inválido.", 400);
  }

  const ci = texto(cuerpo, "ci");
  const correo = texto(cuerpo, "correo").toLowerCase();
  const token = texto(cuerpo, "verificacionToken");

  if (!esCedulaValida(ci)) {
    return respuestaError(
      "validacion",
      "Ingresa una cédula válida antes de consultar tus reportes.",
      422,
    );
  }

  if (!esCorreoValido(correo)) {
    return respuestaError(
      "validacion",
      "Ingresa un correo electrónico válido.",
      422,
    );
  }

  if (!esCorreoInstitucional(correo)) {
    return respuestaError("validacion", mensajeCorreoInstitucional(), 422);
  }

  let sesion: { correo: string; ci: string } | null = null;

  try {
    sesion = verificarTokenVerificacion(token);
  } catch (error) {
    console.error("[api/reportes/consultar] token no verificable.", error);
    return respuestaError(
      "interno",
      "La verificación de identidad no está configurada.",
      500,
    );
  }

  // El token demuestra que esa persona controla la app TOTP de la cédula.
  if (!sesion || sesion.ci !== ci || sesion.correo !== correo) {
    return respuestaError(
      "verificacion",
      "Verifica tu identidad con la app de autenticación antes de consultar tus reportes.",
      401,
    );
  }

  try {
    const ipHash = hashIp(ipDelCliente(request));

    if (await consultasBloqueadas(ipHash, ci)) {
      return respuestaError(
        "limite",
        "Demasiadas consultas fallidas. Espera unos minutos e intenta de nuevo.",
        429,
      );
    }

    const reportes = await buscarReportesEnDb(ci, correo);

    if (reportes.length === 0) {
      await registrarConsultaFallida(ipHash, ci);
      return respuestaError(
        "no_encontrado",
        "No encontramos reportes registrados con esa cédula y correo. Verifica el correo con el que enviaste tu reporte.",
        404,
      );
    }

    // La identidad ya está verificada: es seguro devolver los datos completos
    // de sus propios reportes.
    return respuestaOk({ reportes });
  } catch (error) {
    console.error("[api/reportes/consultar]", error);
    return respuestaError(
      "interno",
      "No pudimos consultar tus reportes. Intenta de nuevo.",
      500,
    );
  }
}
