"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import {
  ESTADOS_REPORTE,
  getEstadoReporteLabel,
  getTipoErrorLabel,
} from "@/lib/catalogos";
import { postJson } from "@/lib/api-cliente";
import { CONFIG } from "@/lib/config";
import { listarMaterias } from "@/lib/materias";
import type { EstadoReporte, EventoReporte, Reporte } from "@/lib/types";

import { ChevronDownIcon } from "@/components/icons";
import { LogoMarca } from "@/components/LogoMarca";
import { ThemeToggle } from "@/components/ThemeToggle";

const formatoFecha = new Intl.DateTimeFormat("es-VE", {
  dateStyle: "medium",
  timeStyle: "short",
});

const JSON_HEADERS = { "Content-Type": "application/json" };

const boton =
  "inline-flex min-h-10 items-center justify-center rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-500/25 disabled:cursor-not-allowed disabled:opacity-50";
const botonPrimario = `${boton} bg-indigo-600 text-white hover:bg-indigo-700`;
const botonSecundario = `${boton} border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800`;
const campo =
  "rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-base text-slate-900 dark:text-slate-100 transition-colors placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10 sm:text-sm";

interface RespuestaApi {
  ok: boolean;
  mensaje?: string;
  [clave: string]: unknown;
}

/** Lee `{ ok, mensaje }` sin romperse si la respuesta no es JSON. */
async function leerRespuesta(respuesta: Response): Promise<RespuestaApi> {
  try {
    return (await respuesta.json()) as RespuestaApi;
  } catch {
    return { ok: false, mensaje: "Respuesta inesperada del servidor." };
  }
}

/**
 * Interpreta el lote de descarga: «1-10», «7» o «10-1». Devuelve el rango
 * ordenado o `null` si el texto no es un rango válido.
 */
function leerRangoLote(valor: string): { desde: number; hasta: number } | null {
  const coincidencia = /^(\d{1,6})(?:\s*-\s*(\d{1,6}))?$/.exec(valor.trim());
  if (!coincidencia) return null;

  const primero = Number(coincidencia[1]);
  const segundo = Number(coincidencia[2] ?? coincidencia[1]);

  if (primero < 1 || segundo < 1) return null;

  return { desde: Math.min(primero, segundo), hasta: Math.max(primero, segundo) };
}

/** «Pendiente → En revisión» para el historial de cada ticket. */
function etiquetaEvento(evento: EventoReporte): string {
  return evento.estadoAnterior
    ? `${getEstadoReporteLabel(evento.estadoAnterior)} → ${getEstadoReporteLabel(evento.estadoNuevo)}`
    : getEstadoReporteLabel(evento.estadoNuevo);
}

/** Checkbox de grupo con estado intermedio cuando hay tickets sueltos marcados. */
function CheckboxGrupo({
  marcado,
  parcial,
  etiqueta,
  onChange,
}: {
  marcado: boolean;
  parcial: boolean;
  etiqueta: string;
  onChange: () => void;
}) {
  return (
    <input
      type="checkbox"
      checked={marcado}
      aria-label={etiqueta}
      onChange={onChange}
      ref={(elemento) => {
        if (elemento) elemento.indeterminate = parcial;
      }}
      className="mt-1 h-5 w-5 shrink-0"
    />
  );
}

export function AdminView({
  miUserId,
  esSuper,
}: {
  miUserId: string;
  esSuper: boolean;
}) {
  const router = useRouter();
  const [reportes, setReportes] = useState<Reporte[]>([]);
  const [total, setTotal] = useState(0);
  const [llegadaDisponible, setLlegadaDisponible] = useState(true);
  const [estado, setEstado] = useState<"" | EstadoReporte>("");
  const [materia, setMateria] = useState("");
  const [q, setQ] = useState("");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [notas, setNotas] = useState<Record<string, string>>({});
  const [historialAbierto, setHistorialAbierto] = useState<ReadonlySet<string>>(
    new Set(),
  );

  const [seleccion, setSeleccion] = useState<ReadonlySet<string>>(new Set());
  const [contraidos, setContraidos] = useState<ReadonlySet<string>>(new Set());
  const [formato, setFormato] = useState<"csv" | "json">("csv");
  const [rangoLote, setRangoLote] = useState("");
  const [loteEstado, setLoteEstado] = useState<"" | EstadoReporte>("");
  const [loteNota, setLoteNota] = useState("");
  const [trabajando, setTrabajando] = useState(false);

  const irAlLogin = useCallback(() => router.replace("/admin/login"), [router]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);

    const parametros = new URLSearchParams();
    if (estado) parametros.set("estado", estado);
    if (materia) parametros.set("materia", materia);
    if (q.trim()) parametros.set("q", q.trim());

    try {
      const respuesta = await fetch(`/api/admin/reportes?${parametros}`, { cache: "no-store" });

      if (respuesta.status === 401) {
        irAlLogin();
        return;
      }

      const datos = await leerRespuesta(respuesta);
      if (!datos.ok) throw new Error(datos.mensaje);

      const lista = (datos.reportes as Reporte[] | undefined) ?? [];
      setReportes(lista);
      setTotal(typeof datos.total === "number" ? datos.total : lista.length);
      setLlegadaDisponible(datos.llegadaDisponible !== false);

      // Solo se conserva lo seleccionado que sigue visible.
      const visibles = new Set(lista.map((r) => r.id));
      setSeleccion((previa) => new Set([...previa].filter((id) => visibles.has(id))));
    } catch (fallo) {
      setError(fallo instanceof Error && fallo.message ? fallo.message : "No pudimos cargar los reportes.");
    } finally {
      setCargando(false);
    }
  }, [estado, materia, q, irAlLogin]);

  useEffect(() => {
    const espera = window.setTimeout(() => void cargar(), 250);
    return () => window.clearTimeout(espera);
  }, [cargar]);

  async function cambiar(reporte: Reporte, nuevo: EstadoReporte) {
    if (nuevo === reporte.estado || guardando) return;
    setGuardando(reporte.id);
    setError(null);
    setAviso(null);

    try {
      const respuesta = await fetch(`/api/admin/reportes/${reporte.id}`, {
        method: "PATCH",
        headers: JSON_HEADERS,
        body: JSON.stringify({ estado: nuevo, nota: notas[reporte.id] ?? "" }),
      });

      if (respuesta.status === 401) {
        irAlLogin();
        return;
      }

      const datos = await leerRespuesta(respuesta);
      if (!datos.ok) throw new Error(datos.mensaje);

      setNotas((previas) => ({ ...previas, [reporte.id]: "" }));
      // Se recarga para que el historial incluya el cambio y su nota.
      await cargar();
    } catch (fallo) {
      setError(fallo instanceof Error && fallo.message ? fallo.message : "No pudimos cambiar el estado.");
    } finally {
      setGuardando(null);
    }
  }

  function alternar(id: string) {
    setSeleccion((previa) => {
      const siguiente = new Set(previa);
      if (!siguiente.delete(id)) siguiente.add(id);
      return siguiente;
    });
  }

  function alternarHistorial(id: string) {
    setHistorialAbierto((previa) => {
      const siguiente = new Set(previa);
      if (!siguiente.delete(id)) siguiente.add(id);
      return siguiente;
    });
  }

  function alternarGrupo(ids: string[]) {
    setSeleccion((previa) => {
      const siguiente = new Set(previa);
      const todos = ids.every((id) => siguiente.has(id));

      for (const id of ids) {
        if (todos) siguiente.delete(id);
        else siguiente.add(id);
      }

      return siguiente;
    });
  }

  /** Agrupa por cédula y ordena como cola de atención: primero la llegada #1. */
  const grupos = useMemo(() => {
    const mapa = new Map<
      string,
      {
        ci: string;
        nombre: string;
        correo: string;
        numeroLlegada?: number;
        reportes: Reporte[];
      }
    >();

    for (const reporte of reportes) {
      const grupo = mapa.get(reporte.ci);

      if (grupo) {
        grupo.reportes.push(reporte);
      } else {
        mapa.set(reporte.ci, {
          ci: reporte.ci,
          nombre: reporte.nombre,
          correo: reporte.correo,
          numeroLlegada: reporte.numeroLlegada,
          reportes: [reporte],
        });
      }
    }

    const lista = [...mapa.values()];

    for (const grupo of lista) {
      // Dentro de cada cédula, del ticket más antiguo al más nuevo.
      grupo.reportes.sort(
        (a, b) =>
          a.creadoEn.localeCompare(b.creadoEn) || a.id.localeCompare(b.id),
      );
      grupo.numeroLlegada = grupo.reportes[0]?.numeroLlegada;
    }

    return lista.sort((a, b) => {
      if (a.numeroLlegada !== undefined && b.numeroLlegada !== undefined) {
        if (a.numeroLlegada !== b.numeroLlegada) {
          return a.numeroLlegada - b.numeroLlegada;
        }
      } else if (a.numeroLlegada !== undefined) {
        return -1;
      } else if (b.numeroLlegada !== undefined) {
        return 1;
      }

      return (a.reportes[0]?.creadoEn ?? "").localeCompare(
        b.reportes[0]?.creadoEn ?? "",
      );
    });
  }, [reportes]);

  const todosContraidos =
    grupos.length > 0 && grupos.every((grupo) => contraidos.has(grupo.ci));

  /**
   * Materias para el filtro: la malla local completa (así el selector no
   * cambia al filtrar) más cualquier materia antigua que solo aparezca en los
   * reportes cargados.
   */
  const opcionesMateria = useMemo(() => {
    const mapa = new Map<string, { codigo: string; nombre: string; nrc: string }>();

    for (const m of listarMaterias()) {
      mapa.set(m.codigo, { codigo: m.codigo, nombre: m.nombre, nrc: m.nrc });
    }

    for (const r of reportes) {
      if (!mapa.has(r.materiaCodigo)) {
        mapa.set(r.materiaCodigo, {
          codigo: r.materiaCodigo,
          nombre: r.materiaNombre,
          nrc: r.nrc,
        });
      }
    }

    return [...mapa.values()].sort((a, b) =>
      a.nombre.localeCompare(b.nombre, "es"),
    );
  }, [reportes]);

  const materiaSeleccionada = opcionesMateria.find(
    (opcion) => opcion.codigo === materia,
  );

  function alternarContraido(ci: string) {
    setContraidos((previa) => {
      const siguiente = new Set(previa);
      if (!siguiente.delete(ci)) siguiente.add(ci);
      return siguiente;
    });
  }

  function alternarTodosContraidos() {
    setContraidos(
      todosContraidos ? new Set() : new Set(grupos.map((grupo) => grupo.ci)),
    );
  }

  const rangoLoteValido = leerRangoLote(rangoLote);

  async function descargar(
    modo:
      | { tipo: "lote"; desde: number; hasta: number }
      | { tipo: "filtro" },
  ) {
    if (trabajando) return;

    setTrabajando(true);
    setError(null);
    setAviso(null);

    try {
      const cuerpo =
        modo.tipo === "lote"
          ? {
              accion: "descargar",
              formato,
              llegadaDesde: modo.desde,
              llegadaHasta: modo.hasta,
            }
          : { accion: "descargar", formato, estado, materia, q: q.trim() };

      const respuesta = await fetch("/api/admin/reportes", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify(cuerpo),
      });

      if (respuesta.status === 401) {
        irAlLogin();
        return;
      }

      if (!respuesta.ok) {
        const datos = await leerRespuesta(respuesta);
        throw new Error(datos.mensaje ?? "No pudimos descargar los reportes.");
      }

      const archivo = await respuesta.blob();
      const nombre =
        /filename="([^"]+)"/.exec(respuesta.headers.get("Content-Disposition") ?? "")?.[1] ??
        `reportes.${formato}`;

      const enlace = document.createElement("a");
      enlace.href = URL.createObjectURL(archivo);
      enlace.download = nombre;
      document.body.append(enlace);
      enlace.click();
      enlace.remove();
      window.setTimeout(() => URL.revokeObjectURL(enlace.href), 10_000);

      const descargados = Number(respuesta.headers.get("X-Reportes-Total") ?? 0);
      const marcados = Number(respuesta.headers.get("X-Reportes-Marcados") ?? 0);
      const truncado = respuesta.headers.get("X-Reportes-Truncado") === "1";

      const delLote =
        modo.tipo === "lote" ? ` del lote ${modo.desde}-${modo.hasta}` : "";

      setAviso(
        `Se descargaron ${descargados} reporte(s)${delLote}` +
          (marcados > 0 ? `; ${marcados} pasaron a «En revisión».` : ".") +
          (truncado ? " Había más: se descargó el máximo permitido, acota el lote o el filtro." : ""),
      );

      await cargar();
    } catch (fallo) {
      setError(fallo instanceof Error && fallo.message ? fallo.message : "No pudimos descargar los reportes.");
    } finally {
      setTrabajando(false);
    }
  }

  async function cambiarLote() {
    if (trabajando || !loteEstado || seleccion.size === 0) return;

    const etiqueta = getEstadoReporteLabel(loteEstado);
    if (!window.confirm(`¿Pasar ${seleccion.size} reporte(s) a «${etiqueta}»?`)) return;

    setTrabajando(true);
    setError(null);
    setAviso(null);

    try {
      const respuesta = await fetch("/api/admin/reportes", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          accion: "estado",
          ids: [...seleccion],
          estado: loteEstado,
          nota: loteNota,
        }),
      });

      if (respuesta.status === 401) {
        irAlLogin();
        return;
      }

      const datos = await leerRespuesta(respuesta);
      if (!datos.ok) throw new Error(datos.mensaje);

      setAviso(`${String(datos.cambiados ?? 0)} de ${seleccion.size} reporte(s) pasaron a «${etiqueta}».`);
      setLoteNota("");
      setSeleccion(new Set());
      await cargar();
    } catch (fallo) {
      setError(fallo instanceof Error && fallo.message ? fallo.message : "No pudimos cambiar el estado.");
    } finally {
      setTrabajando(false);
    }
  }

  async function salir() {
    try {
      await postJson("/api/admin/logout", {});
    } finally {
      irAlLogin();
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <LogoMarca className="h-10 w-auto" />
          <div>
            <h1 className="text-balance text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Reportes de horarios</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Revisa, actualiza y descarga los reportes recibidos.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <button type="button" onClick={salir} className={botonSecundario}>
            Cerrar sesión
          </button>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por ticket, cédula, NRC o código" aria-label="Buscar reportes"
          className={`${campo} min-w-0 flex-1`} />
        <select value={materia} onChange={(e) => setMateria(e.target.value)}
          aria-label="Filtrar por materia"
          title={materiaSeleccionada ? `Código ${materiaSeleccionada.codigo}` : undefined}
          className={`${campo} min-w-0 sm:max-w-xs`}>
          <option value="">Todas las materias</option>
          {materia && !materiaSeleccionada && (
            <option value={materia}>{materia}</option>
          )}
          {opcionesMateria.map((m) => (
            <option key={m.codigo} value={m.codigo}>
              {m.nombre} · NRC {m.nrc}
            </option>
          ))}
        </select>
        <select value={estado} onChange={(e) => setEstado(e.target.value as "" | EstadoReporte)}
          aria-label="Filtrar por estado" className={campo}>
          <option value="">Todos los estados</option>
          {ESTADOS_REPORTE.map((e) => (
            <option key={e.value} value={e.value}>{e.label}</option>
          ))}
        </select>
      </div>

      <section aria-label="Acciones por lote"
        className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shadow-sm">
        <label htmlFor="rango-lote" className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Descargar por lote
        </label>
        <input id="rango-lote" type="text" inputMode="numeric" value={rangoLote}
          onChange={(e) => setRangoLote(e.target.value)} placeholder="1-10"
          aria-label="Rango de números de llegada"
          aria-invalid={rangoLote.trim().length > 0 && !rangoLoteValido}
          aria-describedby="ayuda-lote"
          className={`${campo} w-24 text-center font-mono`} />

        <select value={formato} onChange={(e) => setFormato(e.target.value as "csv" | "json")}
          aria-label="Formato de descarga" className={campo}>
          <option value="csv">CSV (Excel)</option>
          <option value="json">JSON (app de ingreso)</option>
        </select>

        <button type="button" disabled={trabajando || !rangoLoteValido}
          onClick={() => {
            if (rangoLoteValido) void descargar({ tipo: "lote", ...rangoLoteValido });
          }} className={botonPrimario}>
          Descargar lote
        </button>
        <button type="button" disabled={trabajando || total === 0}
          onClick={() => void descargar({ tipo: "filtro" })} className={botonSecundario}>
          Descargar todos ({total}, según filtro)
        </button>

        <div className="flex w-full flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
          <select value={loteEstado} onChange={(e) => setLoteEstado(e.target.value as "" | EstadoReporte)}
            aria-label="Nuevo estado para la selección" className={campo}>
            <option value="">Cambiar estado de la selección…</option>
            {ESTADOS_REPORTE.map((e) => (
              <option key={e.value} value={e.value}>{e.label}</option>
            ))}
          </select>
          <input type="text" maxLength={500} value={loteNota} onChange={(e) => setLoteNota(e.target.value)}
            placeholder="Nota del cambio (opcional)" aria-label="Nota para el lote" className={`${campo} min-w-0 flex-1`} />
          <button type="button" disabled={trabajando || seleccion.size === 0 || !loteEstado}
            onClick={() => void cambiarLote()} className={botonPrimario}>
            Aplicar a {seleccion.size}
          </button>
        </div>

        <p id="ayuda-lote" className={`w-full text-xs ${
          rangoLote.trim() && !rangoLoteValido
            ? "text-rose-700 dark:text-rose-300"
            : "text-slate-500 dark:text-slate-400"
        }`}>
          {rangoLote.trim() && !rangoLoteValido
            ? "Escribe un rango válido de números de llegada, por ejemplo 1-10."
            : "El lote descarga los reportes de las cédulas con número de llegada en el rango (ignora el buscador, el estado y la materia). «Descargar todos» respeta los tres filtros. Al descargar, los «Pendiente de revisión» pasan a «En revisión»."}
        </p>
      </section>

      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>
      )}
      {aviso && (
        <p role="status" className="mt-4 rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300">{aviso}</p>
      )}

      {!llegadaDisponible && reportes.length > 0 && (
        <p role="status" className="mt-4 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
          No se pueden mostrar los números de llegada. Ejecuta <code className="font-mono">supabase/migrations/0011_numero_llegada.sql</code> en el SQL Editor de Supabase (o revisa los logs del servidor si ya la aplicaste) y recarga.
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500 dark:text-slate-400" aria-live="polite">
          {cargando
            ? "Cargando..."
            : `Mostrando ${reportes.length} de ${total} reporte(s) en ${grupos.length} cédula(s)${
                materiaSeleccionada
                  ? ` de ${materiaSeleccionada.nombre} (${materiaSeleccionada.codigo})`
                  : ""
              } (los 200 más recientes)`}
        </p>
        {grupos.length > 0 && (
          <button
            type="button"
            onClick={alternarTodosContraidos}
            className="inline-flex min-h-9 items-center rounded px-1 text-xs font-semibold text-indigo-600 transition-colors hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            {todosContraidos ? "Expandir todas las cédulas" : "Contraer todas las cédulas"}
          </button>
        )}
      </div>

      <ul className="mt-3 space-y-4">
        {grupos.map((grupo) => {
          const idsGrupo = grupo.reportes.map((r) => r.id);
          const seleccionados = idsGrupo.filter((id) => seleccion.has(id)).length;
          const todosGrupo = seleccionados === idsGrupo.length;
          const parcial = seleccionados > 0 && !todosGrupo;
          const contraido = contraidos.has(grupo.ci);

          return (
            <li
              key={grupo.ci}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex min-w-0 items-start gap-3">
                  <CheckboxGrupo
                    marcado={todosGrupo}
                    parcial={parcial}
                    etiqueta={`Seleccionar todos los tickets de la cédula ${grupo.ci}`}
                    onChange={() => alternarGrupo(idsGrupo)}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {grupo.numeroLlegada !== undefined ? "Cédula" : "Cédula"}
                    </p>
                    <p
                      title={
                        grupo.numeroLlegada !== undefined
                          ? `Llegada #${grupo.numeroLlegada} · cédula ${grupo.ci}`
                          : undefined
                      }
                      className="flex flex-wrap items-center gap-x-1.5 font-mono text-lg font-bold tracking-wide text-slate-900 dark:text-slate-100"
                    >
                      {grupo.numeroLlegada !== undefined && (
                        <>
                          <span className="inline-flex min-w-5 items-center justify-center rounded bg-indigo-600 px-1.5 text-xs font-bold leading-5 text-white dark:bg-indigo-500">
                            {grupo.numeroLlegada}
                          </span>
                          <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">-</span>
                        </>
                      )}
                      <span>{grupo.ci}</span>
                    </p>
                    <p className="mt-0.5 break-all text-xs text-slate-600 dark:text-slate-400">
                      {grupo.nombre} · {grupo.correo}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300">
                    {grupo.reportes.length} ticket{grupo.reportes.length === 1 ? "" : "s"}
                  </span>

                  <button
                    type="button"
                    onClick={() => alternarContraido(grupo.ci)}
                    aria-expanded={!contraido}
                    aria-controls={`tickets-${grupo.ci}`}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    {contraido ? "Mostrar" : "Ocultar"}
                    <ChevronDownIcon
                      className={`size-3.5 transition-transform ${contraido ? "" : "rotate-180"}`}
                    />
                  </button>
                </div>
              </div>

              <ul
                id={`tickets-${grupo.ci}`}
                hidden={contraido}
                className="divide-y divide-slate-100 dark:divide-slate-800"
              >
                {grupo.reportes.map((r) => {
                  const eventos = r.eventos ?? [];
                  const historialVisible = historialAbierto.has(r.id);
                  // La nota que ve el alumno: la del último cambio a «Resuelto».
                  const eventoVisible =
                    r.estado === "resuelto"
                      ? [...eventos]
                          .reverse()
                          .find((e) => e.estadoNuevo === "resuelto" && e.estadoAnterior !== null)
                      : undefined;

                  return (
                    <li key={r.id} className="px-4 py-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex min-w-0 gap-3">
                          <input type="checkbox" checked={seleccion.has(r.id)} onChange={() => alternar(r.id)}
                            aria-label={`Seleccionar ${r.ticket}`} className="mt-1 h-5 w-5 shrink-0" />
                          <div className="min-w-0">
                            <p className="font-mono text-sm font-bold text-indigo-700 dark:text-indigo-300">{r.ticket}</p>
                            <p className="mt-0.5 text-sm font-semibold text-slate-800 dark:text-slate-200">
                              {r.materiaNombre} <span className="font-normal text-slate-500 dark:text-slate-400">· NRC {r.nrc} · {r.materiaCodigo}</span>
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {getTipoErrorLabel(r.tipo_error)}
                              {r.tipoErrorDetalle ? ` (${r.tipoErrorDetalle})` : ""} · {formatoFecha.format(new Date(r.creadoEn))}
                            </p>
                          </div>
                        </div>
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                          {getEstadoReporteLabel(r.estado)}
                        </span>
                      </div>

                      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-300">{r.motivo}</p>
                      <p className="mt-1.5 break-all text-xs text-slate-500 dark:text-slate-400">
                        {r.nombre} · {r.correo}
                      </p>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <input type="text" maxLength={500} placeholder="Nota del cambio (opcional)" aria-label={`Nota para ${r.ticket}`}
                          value={notas[r.id] ?? ""} onChange={(e) => setNotas((p) => ({ ...p, [r.id]: e.target.value }))}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400 sm:text-sm" />
                        {ESTADOS_REPORTE.filter((e) => e.value !== r.estado).map((e) => (
                          <button key={e.value} type="button" disabled={guardando === r.id} onClick={() => void cambiar(r, e.value)}
                            className="min-h-9 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-slate-900 disabled:bg-indigo-400">
                            Pasar a «{e.label}»
                          </button>
                        ))}
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        La nota al pasar a «Resuelto» la verá el alumno; las demás son solo para administradores.
                      </p>

                      {eventos.length > 0 && (
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() => alternarHistorial(r.id)}
                            aria-expanded={historialVisible}
                            aria-controls={`historial-${r.id}`}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-slate-600 transition-colors hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-400 dark:hover:text-indigo-300"
                          >
                            Historial de notas ({eventos.length})
                            <ChevronDownIcon
                              className={`size-3.5 transition-transform ${historialVisible ? "rotate-180" : ""}`}
                            />
                          </button>

                          {historialVisible && (
                            <ol
                              id={`historial-${r.id}`}
                              className="mt-2 space-y-3 border-l-2 border-slate-200 pl-3 dark:border-slate-700"
                            >
                              {eventos.map((evento) => (
                                <li key={evento.id}>
                                  <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                                    {etiquetaEvento(evento)} · {formatoFecha.format(new Date(evento.creadoEn))}
                                    {evento.id === eventoVisible?.id && evento.nota && (
                                      <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                                        Visible para el alumno
                                      </span>
                                    )}
                                  </p>
                                  {evento.nota ? (
                                    <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-200">
                                      {evento.nota}
                                    </p>
                                  ) : (
                                    <p className="mt-0.5 text-xs italic text-slate-500 dark:text-slate-400">
                                      Sin nota
                                    </p>
                                  )}
                                  {evento.adminEmail && (
                                    <p className="mt-0.5 break-all text-xs text-slate-500 dark:text-slate-400">
                                      {evento.adminEmail}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ol>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>

      {esSuper && <PanelAdministradores miUserId={miUserId} onSesionCaducada={irAlLogin} />}
      <PanelEnrolamientoEstudiantes onSesionCaducada={irAlLogin} />
    </main>
  );
}

// ── Códigos de enrolamiento para estudiantes ────────────────────────────────

interface CodigoGenerado {
  codigo: string;
  expiraEn: string;
  maxCedulas?: number;
}

function TarjetaCodigo({
  titulo,
  codigo,
  expiraEn,
}: {
  titulo: string;
  codigo: string;
  expiraEn: string;
}) {
  return (
    <div
      role="status"
      className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-3"
    >
      <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
        {titulo}
      </p>
      <p className="mt-1 select-all break-all font-mono text-lg font-bold tracking-[0.2em] text-emerald-900 dark:text-emerald-200">
        {codigo}
      </p>
      <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
        Vence el {formatoFecha.format(new Date(expiraEn))}. Compártelo por un
        canal seguro; no se volverá a mostrar.
      </p>
    </div>
  );
}

function PanelEnrolamientoEstudiantes({
  onSesionCaducada,
}: {
  onSesionCaducada: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [cantidad, setCantidad] = useState("30");
  const [ci, setCi] = useState("");
  const [generandoLote, setGenerandoLote] = useState(false);
  const [generandoIndividual, setGenerandoIndividual] = useState(false);
  const [errorLote, setErrorLote] = useState<string | null>(null);
  const [errorIndividual, setErrorIndividual] = useState<string | null>(null);
  const [resultadoLote, setResultadoLote] = useState<CodigoGenerado | null>(
    null,
  );
  const [resultadoIndividual, setResultadoIndividual] =
    useState<CodigoGenerado | null>(null);

  /** Devuelve `null` si la sesión caducó (el padre ya recibió el aviso). */
  async function pedirCodigo(
    url: string,
    cuerpo: unknown,
  ): Promise<CodigoGenerado | null> {
    const respuesta = await fetch(url, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify(cuerpo),
    });

    if (respuesta.status === 401) {
      onSesionCaducada();
      return null;
    }

    const datos = await leerRespuesta(respuesta);
    if (!datos.ok) throw new Error(datos.mensaje);

    return {
      codigo: String(datos.codigo ?? ""),
      expiraEn: String(datos.expiraEn ?? ""),
      maxCedulas:
        typeof datos.maxCedulas === "number" ? datos.maxCedulas : undefined,
    };
  }

  async function generarLote(event: FormEvent) {
    event.preventDefault();
    if (generandoLote) return;

    setGenerandoLote(true);
    setErrorLote(null);
    setResultadoLote(null);

    try {
      const datos = await pedirCodigo(
        "/api/admin/estudiantes/enrolamiento/lote",
        { cantidad: Number(cantidad) },
      );

      if (datos) setResultadoLote(datos);
    } catch (fallo) {
      setErrorLote(
        fallo instanceof Error && fallo.message
          ? fallo.message
          : "No pudimos generar el código de lote.",
      );
    } finally {
      setGenerandoLote(false);
    }
  }

  async function generarIndividual(event: FormEvent) {
    event.preventDefault();
    if (generandoIndividual) return;

    setGenerandoIndividual(true);
    setErrorIndividual(null);
    setResultadoIndividual(null);

    try {
      const datos = await pedirCodigo(
        "/api/admin/estudiantes/enrolamiento",
        { ci },
      );

      if (datos) setResultadoIndividual(datos);
    } catch (fallo) {
      setErrorIndividual(
        fallo instanceof Error && fallo.message
          ? fallo.message
          : "No pudimos generar el código de reinicio.",
      );
    } finally {
      setGenerandoIndividual(false);
    }
  }

  const claseError =
    "mt-3 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300";

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
      <button
        type="button"
        onClick={() => setAbierto((valor) => !valor)}
        aria-expanded={abierto}
        className="flex w-full items-center justify-between rounded-lg text-left text-sm font-semibold text-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-200"
      >
        Códigos de enrolamiento y reinicio para estudiantes
        <span aria-hidden="true">{abierto ? "−" : "+"}</span>
      </button>

      {abierto && (
        <div className="mt-4 space-y-5">
          <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
            Los códigos vencen a las {CONFIG.duracionCodigoEnrolamientoHoras}{" "}
            horas y se muestran una sola vez. Compártelos por un canal seguro.
          </p>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Código para varios estudiantes
            </p>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
              Un solo código para que hasta la cantidad indicada de cédulas se
              enrolen. No sirve para cédulas que ya tengan app: esas necesitan
              el reinicio de abajo.
            </p>

            <form
              onSubmit={generarLote}
              className="mt-3 flex flex-wrap items-end gap-3"
            >
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="enrolamiento-cantidad"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Cantidad de cédulas
                </label>
                <input
                  id="enrolamiento-cantidad"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={CONFIG.maxCedulasPorCodigoEnrolamiento}
                  step={1}
                  required
                  value={cantidad}
                  onChange={(event) =>
                    setCantidad(event.target.value.replace(/\D/g, ""))
                  }
                  className={`${campo} mt-1 w-full`}
                />
              </div>
              <button
                type="submit"
                disabled={generandoLote}
                className={botonPrimario}
              >
                {generandoLote ? "Generando..." : "Generar código"}
              </button>
            </form>

            {errorLote && (
              <p role="alert" className={claseError}>
                {errorLote}
              </p>
            )}

            {resultadoLote && (
              <div className="mt-3">
                <TarjetaCodigo
                  titulo={`Código para hasta ${
                    resultadoLote.maxCedulas ?? cantidad
                  } cédulas`}
                  codigo={resultadoLote.codigo}
                  expiraEn={resultadoLote.expiraEn}
                />
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Reiniciar una cédula
            </p>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
              Invalida la app actual de esa cédula. Úsalo si cambió de teléfono
              o lo perdió. No se pueden reiniciar varias cédulas con este
              formulario.
            </p>

            <form
              onSubmit={generarIndividual}
              className="mt-3 flex flex-wrap items-end gap-3"
            >
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="enrolamiento-ci"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Cédula del estudiante
                </label>
                <input
                  id="enrolamiento-ci"
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  required
                  value={ci}
                  onChange={(event) =>
                    setCi(event.target.value.replace(/\D/g, "").slice(0, 8))
                  }
                  placeholder="Ej. 12345678"
                  className={`${campo} mt-1 w-full`}
                />
              </div>
              <button
                type="submit"
                disabled={generandoIndividual}
                className={botonPrimario}
              >
                {generandoIndividual ? "Generando..." : "Generar reinicio"}
              </button>
            </form>

            {errorIndividual && (
              <p role="alert" className={claseError}>
                {errorIndividual}
              </p>
            )}

            {resultadoIndividual && (
              <div className="mt-3">
                <TarjetaCodigo
                  titulo={`Código de reinicio para la cédula ${ci}`}
                  codigo={resultadoIndividual.codigo}
                  expiraEn={resultadoIndividual.expiraEn}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

// ── Gestión de administradores ──────────────────────────────────────────────

type Rol = "admin" | "super";

interface AdministradorFila {
  userId: string;
  email: string;
  rol: Rol;
  creadoEn: string;
  totpActivo: boolean;
}

function PanelAdministradores({
  miUserId,
  onSesionCaducada,
}: {
  miUserId: string;
  onSesionCaducada: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState<AdministradorFila[]>([]);
  const [correo, setCorreo] = useState("");
  const [clave, setClave] = useState("");
  const [rol, setRol] = useState<Rol>("admin");
  const [cargando, setCargando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);

    try {
      const respuesta = await fetch("/api/admin/administradores", { cache: "no-store" });

      if (respuesta.status === 401) {
        onSesionCaducada();
        return;
      }

      const datos = await leerRespuesta(respuesta);
      if (!datos.ok) throw new Error(datos.mensaje);
      setLista((datos.administradores as AdministradorFila[] | undefined) ?? []);
    } catch (fallo) {
      setError(fallo instanceof Error && fallo.message ? fallo.message : "No pudimos cargar los administradores.");
    } finally {
      setCargando(false);
    }
  }, [onSesionCaducada]);

  useEffect(() => {
    if (abierto) void cargar();
  }, [abierto, cargar]);

  async function agregar(event: FormEvent) {
    event.preventDefault();
    if (enviando) return;

    setEnviando(true);
    setError(null);
    setAviso(null);

    try {
      const respuesta = await fetch("/api/admin/administradores", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ correo, clave, rol }),
      });

      if (respuesta.status === 401) {
        onSesionCaducada();
        return;
      }

      const datos = await leerRespuesta(respuesta);
      if (!datos.ok) throw new Error(datos.mensaje);

      setAviso(
        datos.creado
          ? "Usuario creado y autorizado. Comparte la contraseña temporal por un canal seguro."
          : "Usuario autorizado como administrador.",
      );
      setCorreo("");
      setClave("");
      setRol("admin");
      await cargar();
    } catch (fallo) {
      setError(fallo instanceof Error && fallo.message ? fallo.message : "No pudimos agregar al administrador.");
    } finally {
      setEnviando(false);
    }
  }

  async function cambiarRol(fila: AdministradorFila, nuevo: Rol) {
    const accion = nuevo === "super" ? "hacer super administrador a" : "quitar el rol de super administrador a";
    if (enviando || !window.confirm(`¿Seguro que quieres ${accion} ${fila.email}?`)) return;

    setEnviando(true);
    setError(null);
    setAviso(null);

    try {
      const respuesta = await fetch("/api/admin/administradores", {
        method: "PATCH",
        headers: JSON_HEADERS,
        body: JSON.stringify({ id: fila.userId, rol: nuevo }),
      });

      if (respuesta.status === 401) {
        onSesionCaducada();
        return;
      }

      const datos = await leerRespuesta(respuesta);
      if (!datos.ok) throw new Error(datos.mensaje);

      setAviso(`Rol actualizado: ${fila.email} ahora es ${nuevo === "super" ? "super administrador" : "administrador"}.`);
      await cargar();
    } catch (fallo) {
      setError(fallo instanceof Error && fallo.message ? fallo.message : "No pudimos cambiar el rol.");
    } finally {
      setEnviando(false);
    }
  }

  async function quitar(fila: AdministradorFila) {
    if (enviando || !window.confirm(`¿Quitar el acceso de administrador a ${fila.email}?`)) return;

    setEnviando(true);
    setError(null);
    setAviso(null);

    try {
      const respuesta = await fetch(`/api/admin/administradores?id=${encodeURIComponent(fila.userId)}`, {
        method: "DELETE",
      });

      if (respuesta.status === 401) {
        onSesionCaducada();
        return;
      }

      const datos = await leerRespuesta(respuesta);
      if (!datos.ok) throw new Error(datos.mensaje);

      setAviso(`Se quitó el acceso a ${fila.email}.`);
      await cargar();
    } catch (fallo) {
      setError(fallo instanceof Error && fallo.message ? fallo.message : "No pudimos quitar al administrador.");
    } finally {
      setEnviando(false);
    }
  }

  async function reiniciarApp(fila: AdministradorFila) {
    if (
      enviando ||
      !window.confirm(
        `¿Reiniciar la app de autenticación de ${fila.email}? Deberá vincularla de nuevo en su próximo inicio de sesión.`,
      )
    ) {
      return;
    }

    setEnviando(true);
    setError(null);
    setAviso(null);

    try {
      const respuesta = await fetch("/api/admin/totp/reiniciar", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ userId: fila.userId }),
      });

      if (respuesta.status === 401) {
        onSesionCaducada();
        return;
      }

      const datos = await leerRespuesta(respuesta);
      if (!datos.ok) throw new Error(datos.mensaje);

      setAviso(`Se reinició la app de ${fila.email}. Debe vincularla al entrar.`);
      await cargar();
    } catch (fallo) {
      setError(
        fallo instanceof Error && fallo.message
          ? fallo.message
          : "No pudimos reiniciar la app de autenticación.",
      );
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="mt-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
      <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}
        className="flex w-full items-center justify-between rounded-lg text-left text-sm font-semibold text-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-200">
        Administradores
        <span aria-hidden="true">{abierto ? "−" : "+"}</span>
      </button>

      {abierto && (
        <div className="mt-4 space-y-4">
          {error && (
            <p role="alert" className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>
          )}
          {aviso && (
            <p role="status" className="rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300">{aviso}</p>
          )}

          <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {cargando && lista.length === 0 && <li className="py-2 text-slate-500 dark:text-slate-400">Cargando...</li>}
            {lista.map((fila) => (
              <li key={fila.userId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="break-all text-slate-800 dark:text-slate-200">
                  {fila.email}
                  {fila.userId === miUserId && <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">(tú)</span>}
                  <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${fila.rol === "super" ? "bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"}`}>
                    {fila.rol === "super" ? "Super admin" : "Admin"}
                  </span>
                  <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${fila.totpActivo ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"}`}>
                    {fila.totpActivo ? "App vinculada" : "Sin app"}
                  </span>
                </span>
                <span className="flex flex-wrap gap-2">
                  <button type="button" disabled={enviando}
                    onClick={() => void reiniciarApp(fila)}
                    className="min-h-9 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-300 dark:hover:bg-slate-800 disabled:opacity-50">
                    Reiniciar app
                  </button>
                  {fila.userId !== miUserId && (
                    <>
                      <button type="button" disabled={enviando}
                        onClick={() => void cambiarRol(fila, fila.rol === "super" ? "admin" : "super")}
                        className="min-h-9 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-300 dark:hover:bg-slate-800 disabled:opacity-50">
                        {fila.rol === "super" ? "Quitar super" : "Hacer super"}
                      </button>
                      <button type="button" disabled={enviando} onClick={() => void quitar(fila)}
                        className="min-h-9 rounded-lg border border-rose-200 dark:border-rose-500/30 px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:text-rose-300 dark:hover:bg-rose-500/15 disabled:opacity-50">
                        Quitar acceso
                      </button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>

          <form onSubmit={agregar} className="flex flex-wrap items-end gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
            <div className="min-w-0 flex-1">
              <label htmlFor="nuevo-admin-correo" className="block text-xs font-medium text-slate-600 dark:text-slate-400">Correo</label>
              <input id="nuevo-admin-correo" type="email" required value={correo}
                onChange={(e) => setCorreo(e.target.value)} className={`${campo} mt-1 w-full`} />
            </div>
            <div className="min-w-0 flex-1">
              <label htmlFor="nuevo-admin-clave" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Contraseña temporal (solo si el usuario aún no existe)
              </label>
              <input id="nuevo-admin-clave" type="password" minLength={10} maxLength={72}
                autoComplete="new-password" value={clave}
                onChange={(e) => setClave(e.target.value)} className={`${campo} mt-1 w-full`} />
            </div>
            <div>
              <label htmlFor="nuevo-admin-rol" className="block text-xs font-medium text-slate-600 dark:text-slate-400">Rol</label>
              <select id="nuevo-admin-rol" value={rol} onChange={(e) => setRol(e.target.value as Rol)}
                className={`${campo} mt-1`}>
                <option value="admin">Admin</option>
                <option value="super">Super admin</option>
              </select>
            </div>
            <button type="submit" disabled={enviando} className={botonPrimario}>
              {enviando ? "Guardando..." : "Autorizar"}
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
