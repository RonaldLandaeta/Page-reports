import type { Metadata } from "next";

import { ConsultarView } from "./ConsultarView";

export const metadata: Metadata = {
  title: "Consultar mis tickets",
  description:
    "Consulta todos tus reportes de horario con tu cédula, correo institucional y app de autenticación.",
};

export default function ConsultarPage() {
  return <ConsultarView />;
}
