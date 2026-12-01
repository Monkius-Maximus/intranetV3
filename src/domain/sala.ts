import { z } from 'zod';

// Salas de reunião e suas reservas. O quadro do dia (tela "Salas de reunião")
// mostra, por sala, o que está ocupado e o que está livre.

export interface Sala {
  id: number;
  nome: string; // "Sala 3", "Auditório"
  descricao: string | null; // andar, capacidade, equipamentos…
}

export interface Reserva {
  id: number;
  salaId: number;
  titulo: string;
  data: string; // YYYY-MM-DD (horário de Brasília/Recife)
  inicio: string; // HH:MM
  fim: string; // HH:MM, sempre depois do início (mesmo dia)
  responsavel: string | null; // quem vai usar
  criadoPor: number | null; // conta que reservou (pode editar/excluir)
  uid: string | null; // UID do evento quando veio de um .ics — reimportar não duplica
}

// Duas reservas da MESMA sala no MESMO dia conflitam se os intervalos se
// sobrepõem (encostar — uma termina 10:00, outra começa 10:00 — não conflita).
export function conflitoDe(reservas: Reserva[], r: Omit<Reserva, 'id'> & { id?: number }): Reserva | undefined {
  return reservas.find(
    (x) => x.id !== r.id && x.salaId === r.salaId && x.data === r.data && r.inicio < x.fim && x.inicio < r.fim,
  );
}

// ----------------------------------------------------------------- validação
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'hora no formato HH:MM');
export const dataSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'data no formato AAAA-MM-DD');

export const criarSalaSchema = z.object({
  nome: z.string().trim().min(1).max(80),
  descricao: z.string().trim().max(255).nullable().default(null),
});
export const atualizarSalaSchema = z
  .object({
    nome: z.string().trim().min(1).max(80),
    descricao: z.string().trim().max(255).nullable(),
  })
  .partial();

const reservaCampos = {
  salaId: z.number().int().positive(),
  titulo: z.string().trim().min(1).max(120),
  data: dataSchema,
  inicio: hora,
  fim: hora,
  responsavel: z.string().trim().max(120).nullable(),
};
// "fim depois do início" é checado no repositório, depois de mesclar o PATCH —
// um lugar só para a regra, valendo para criar, editar e importar.
export const criarReservaSchema = z.object({ ...reservaCampos, responsavel: reservaCampos.responsavel.default(null) });
export const atualizarReservaSchema = z.object(reservaCampos).partial();

export type DadosNovaSala = z.infer<typeof criarSalaSchema>;
export type PatchSala = z.infer<typeof atualizarSalaSchema>;
export type DadosNovaReserva = z.infer<typeof criarReservaSchema>;
export type PatchReserva = z.infer<typeof atualizarReservaSchema>;
