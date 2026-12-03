"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import {
  VerificacionTotp,
  type VerificacionAprobada,
} from "@/components/VerificacionTotp";
import {
  AlertIcon,
  ArrowRightIcon,
  ChatIcon,
  ClockIcon,
  DocumentIcon,
  InboxIcon,
  MailIcon,
  SearchIcon,
  ShieldIcon,
} from "@/components/icons";
import { useReportes } from "@/context/ReportesContext";
import { ErrorApi } from "@/lib/api-cliente";
import { getEstadoReporteLabel, getTipoErrorLabel } from "@/lib/catalogos";
import type { EstadoReporte, Reporte } from "@/lib/types";
import { olvidarVerificacionSesion } from "@/lib/verificacion-cliente";
import {
  CEDULA_MAX_DIGITOS,
  CEDULA_MIN_DIGITOS,
  esCedulaValida,
  esCorreoInstitucional,
  esCorreoValido,
  mensajeCorreoInstitucional,
} from "@/lib/validaciones";

const ESTILOS_ESTADO: Record<EstadoReporte, string> = {
  pendiente: "border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300",
  "en-revision": "border-sky-200 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300",
  resuelto: "border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
};

const formatoFecha = new Intl.DateTimeFormat("es-VE", {
  dateStyle: "medium",
  timeStyle: "short",
});

interface ErroresConsulta {
  ci?: string;
  correo?: string;
}

type Paso = "datos" | "verificar";

function Dato({
  etiqueta,
  children,
}: {
  etiqueta: string;
  children: ReactNode;
}) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{etiqueta}</dt>
      <dd className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-200">{children}</dd>
    </div>
  );
}

function TarjetaReporte({ reporte }: { reporte: Reporte }) {
  return (
    <article className="animate-fade-in overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <DocumentIcon className="size-5" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Ticket
            </p>
            <h3 className="font-mono text-lg font-semibold tracking-wider text-slate-900 dark:text-slate-100">
              {reporte.ticket}
            </h3>
          </div>
        </div>

        <span
          className={`inline-flex w-fit items-center rounded-full border px-3 py-1 text-xs font-semibold ${ESTILOS_ESTADO[reporte.estado]}`}
        >
          {getEstadoReporteLabel(reporte.estado)}
        </span>
      </div>

      <dl className="grid gap-5 px-5 py-5 sm:grid-cols-2">
        <Dato etiqueta="Materia">
          {reporte.materiaNombre}
          <span className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-slate-400">
            NRC {reporte.nrc} · {reporte.materiaCodigo}
          </span>
        </Dato>
        <Dato etiqueta="Tipo de error">
          {getTipoErrorLabel(reporte.tipo_error)}
          {reporte.tipoErrorDetalle && (
            <span className="mt-0.5 block break-words text-xs font-normal text-slate-500 dark:text-slate-400">
              {reporte.tipoErrorDetalle}
            </span>
          )}
        </Dato>
        <Dato etiqueta="Fecha de registro">
          {formatoFecha.format(new Date(reporte.creadoEn))}
        </Dato>
        <Dato etiqueta="Reportado por">
          {reporte.nombre}
          <span className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-slate-400">
            CI {reporte.ci}
          </span>
        </Dato>
      </dl>

      {reporte.ultimaNota && (
        <div className="border-t border-slate-100 dark:border-slate-800 px-5 py-4">
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3 dark:border-indigo-500/30 dark:bg-indigo-500/10">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
              <ChatIcon className="size-3.5" />
              Nota del equipo
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800 dark:text-slate-100">
              {reporte.ultimaNota.nota}
            </p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Resuelto el {formatoFecha.format(new Date(reporte.ultimaNota.creadoEn))}
            </p>
          </div>
        </div>
      )}

      <div className="border-t border-slate-100 dark:border-slate-800 px-5 py-4">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Motivo</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700 dark:text-slate-300">
          {reporte.motivo}
        </p>
      </div>
    </article>
  );
}

export function ConsultarView() {
  const { buscarReportes } = useReportes();

  const [paso, setPaso] = useState<Paso>("datos");
  const [ci, setCi] = useState("");
  const [correo, setCorreo] = useState("");
  const [errores, setErrores] = useState<ErroresConsulta>({});
  const [verificacion, setVerificacion] =
    useState<VerificacionAprobada | null>(null);
  const [rondaVerificacion, setRondaVerificacion] = useState(0);
  const [reportes, setReportes] = useState<Reporte[] | null>(null);
  const [consultando, setConsultando] = useState(false);
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);

  // Cuando la verificación TOTP se aprueba, se cargan todos los tickets.
  useEffect(() => {
    if (!verificacion) {
      setReportes(null);
      setConsultando(false);
      return;
    }

    let vigente = true;

    setConsultando(true);
    setErrorGeneral(null);
    setReportes(null);

    buscarReportes(verificacion.ci, verificacion.correo, verificacion.token)
      .then((lista) => {
        if (vigente) setReportes(lista);
      })
      .catch((error) => {
        if (!vigente) return;

        if (error instanceof ErrorApi && error.codigo === "verificacion") {
          olvidarVerificacionSesion();
          setVerificacion(null);
          setRondaVerificacion((ronda) => ronda + 1);
        }

        setErrorGeneral(
          error instanceof Error
            ? error.message
            : "No pudimos consultar tus reportes. Intenta de nuevo en unos segundos.",
        );
      })
      .finally(() => {
        if (vigente) setConsultando(false);
      });

    return () => {
      vigente = false;
    };
  }, [verificacion, buscarReportes]);

  function limpiarError(campo: "ci" | "correo") {
    setErrores((previos) => {
      const siguientes = { ...previos };
      delete siguientes[campo];
      return siguientes;
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nuevosErrores: ErroresConsulta = {};

    if (!esCedulaValida(ci)) {
      nuevosErrores.ci = `Ingresa la cédula de ${CEDULA_MIN_DIGITOS} a ${CEDULA_MAX_DIGITOS} dígitos.`;
    }

    if (!esCorreoValido(correo)) {
      nuevosErrores.correo = "Ingresa tu correo electrónico.";
    } else if (!esCorreoInstitucional(correo)) {
      nuevosErrores.correo = mensajeCorreoInstitucional();
    }

    setErrores(nuevosErrores);
    setErrorGeneral(null);

    if (Object.keys(nuevosErrores).length > 0) {
      const primerCampo = Object.keys(nuevosErrores)[0];
      document.getElementById(primerCampo)?.focus();
      return;
    }

    setPaso("verificar");
  }

  function volverADatos() {
    setPaso("datos");
    setVerificacion(null);
    setReportes(null);
    setErrorGeneral(null);
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-sky-100 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300">
          <SearchIcon className="size-3.5" />
          Consulta protegida
        </span>
        <h1 className="mt-3 text-balance text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
          Consulta todos tus reportes
        </h1>
        <p className="mx-auto mt-2 max-w-xl text-pretty text-sm leading-6 text-slate-600 dark:text-slate-400">
          Ingresa tu cédula y tu correo institucional. Después confirma tu
          identidad con la app de autenticación y verás todos los tickets
          asociados.
        </p>
      </div>

      {paso === "datos" ? (
        <form
          noValidate
          onSubmit={handleSubmit}
          className="mt-7 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm"
        >
          <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-4 sm:px-6">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Datos del estudiante
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Usa la misma cédula y el mismo correo con los que enviaste tus
              reportes.
            </p>
          </div>

          <div className="px-5 py-5 sm:px-6">
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="ci"
                  className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  Cédula <span className="text-rose-500 dark:text-rose-400">*</span>
                </label>
                <input
                  id="ci"
                  name="ci"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={CEDULA_MAX_DIGITOS}
                  placeholder="Ej. 12345678"
                  value={ci}
                  onChange={(event) => {
                    setCi(
                      event.target.value
                        .replace(/\D/g, "")
                        .slice(0, CEDULA_MAX_DIGITOS),
                    );
                    limpiarError("ci");
                  }}
                  required
                  aria-invalid={Boolean(errores.ci)}
                  aria-describedby={errores.ci ? "consulta-ci-error" : undefined}
                  className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base text-slate-900 dark:text-slate-100 transition-colors placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-4 sm:text-sm ${
                    errores.ci
                      ? "border-rose-400 dark:border-rose-500/60 focus:border-rose-500 focus:ring-rose-500/10"
                      : "border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 focus:border-indigo-500 focus:ring-indigo-500/10"
                  }`}
                />
                {errores.ci && (
                  <p
                    id="consulta-ci-error"
                    role="alert"
                    className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400"
                  >
                    <AlertIcon className="mt-px size-3.5 shrink-0" />
                    {errores.ci}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="correo"
                  className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  Correo institucional <span className="text-rose-500 dark:text-rose-400">*</span>
                </label>
                <input
                  id="correo"
                  name="correo"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={254}
                  placeholder="Ej. ana.martinez@est.ucab.edu.ve"
                  value={correo}
                  onChange={(event) => {
                    setCorreo(
                      event.target.value
                        .toLowerCase()
                        .replace(/\s+/g, "")
                        .slice(0, 254),
                    );
                    limpiarError("correo");
                  }}
                  required
                  aria-invalid={Boolean(errores.correo)}
                  aria-describedby={errores.correo ? "consulta-correo-error" : undefined}
                  className={`w-full rounded-xl border bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base text-slate-900 dark:text-slate-100 transition-colors placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-4 sm:text-sm ${
                    errores.correo
                      ? "border-rose-400 dark:border-rose-500/60 focus:border-rose-500 focus:ring-rose-500/10"
                      : "border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 focus:border-indigo-500 focus:ring-indigo-500/10"
                  }`}
                />
                {errores.correo && (
                  <p
                    id="consulta-correo-error"
                    role="alert"
                    className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400"
                  >
                    <AlertIcon className="mt-px size-3.5 shrink-0" />
                    {errores.correo}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 dark:border-slate-800 pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-start gap-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
                <ShieldIcon className="mt-0.5 size-4 shrink-0 text-slate-500 dark:text-slate-400" />
                Primero confirmaremos tu identidad con la app de autenticación.
              </p>
              <button
                type="submit"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-500/25 active:bg-indigo-800"
              >
                <ShieldIcon className="size-4" />
                Continuar
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="mt-7 space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Consultando los reportes de
              </p>
              <p className="mt-0.5 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                CI {ci} · <span className="break-all font-normal">{correo}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={volverADatos}
              className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              Cambiar datos
            </button>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-5 shadow-sm sm:px-6">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Confirma tu identidad
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
              Abre tu app de autenticación y escribe el código de 6 dígitos para
              la cédula <span className="font-semibold">{ci}</span>.
            </p>

            <VerificacionTotp
              key={`${ci}:${correo}:${rondaVerificacion}`}
              correo={correo}
              ci={ci}
              onVerifiedChange={setVerificacion}
            />
          </div>

          <div aria-live="polite" className="space-y-4">
            {consultando && (
              <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-6 text-sm text-slate-600 dark:text-slate-400 shadow-sm">
                <span className="size-4 animate-spin rounded-full border-2 border-slate-300 border-t-indigo-600 dark:border-slate-700 dark:border-t-indigo-400" />
                Buscando tus tickets...
              </div>
            )}

            {errorGeneral && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-4 py-3 text-sm leading-6 text-rose-700 dark:text-rose-300"
              >
                <AlertIcon className="mt-0.5 size-4 shrink-0" />
                <p>{errorGeneral}</p>
              </div>
            )}

            {reportes && reportes.length === 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-10 text-center shadow-sm">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                  <InboxIcon className="size-6" />
                </span>
                <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
                  No encontramos reportes con esos datos
                </h2>
                <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-slate-500 dark:text-slate-400">
                  Revisa que el correo sea el mismo con el que enviaste el
                  reporte. Si aún no has reportado nada, puedes hacerlo ahora.
                </p>
                <div className="mt-5 flex flex-col justify-center gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={volverADatos}
                    className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-300 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    Cambiar datos
                  </button>
                  <Link
                    href="/reportar"
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-500/25"
                  >
                    Reportar un problema
                    <ArrowRightIcon className="size-4" />
                  </Link>
                </div>
              </div>
            )}

            {reportes && reportes.length > 0 && (
              <>
                <div className="flex items-center justify-between gap-3 px-1">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Tus tickets ({reportes.length})
                  </h2>
                  <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <ShieldIcon className="size-3.5" />
                    Identidad verificada
                  </p>
                </div>

                {reportes.map((reporte) => (
                  <TarjetaReporte key={reporte.id} reporte={reporte} />
                ))}
              </>
            )}
          </div>
        </div>
      )}

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <span className="flex size-9 items-center justify-center rounded-xl bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400">
            <MailIcon className="size-4" />
          </span>
          <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Todos tus tickets en un solo lugar
          </h2>
          <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
            Al verificar tu identidad verás todos los reportes asociados a tu
            cédula y correo, sin necesidad de recordar cada ticket.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <span className="flex size-9 items-center justify-center rounded-xl bg-violet-50 dark:bg-violet-500/15 text-violet-600 dark:text-violet-400">
            <ClockIcon className="size-4" />
          </span>
          <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Estados del reporte
          </h2>
          <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
            Pendiente de revisión → En revisión → Resuelto. Puedes volver a
            consultar tus tickets cuando quieras.
          </p>
        </div>
      </div>

      <p className="mt-6 text-center text-xs leading-5 text-slate-500 dark:text-slate-400">
        La consulta se valida en el servidor con tu app de autenticación.
      </p>
    </div>
  );
}
