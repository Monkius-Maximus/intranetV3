import { z } from 'zod';

// Salas de reunião e seus eventos (reservas). O quadro do dia (tela "Salas de
// reunião") mostra, por sala, o que está ocupado e o que está livre.
//
// Sala FÍSICA: duas reservas não podem se sobrepor.
// Sala VIRTUAL (Meet, Teams…): cada evento traz o próprio link, então vários
// podem acontecer ao mesmo tempo — não há conflito de horário.

export interface Sala {
  id: number;
  nome: string; // "Sala 101", "Auditório", "Reuniões abertas (Meet)"
  descricao: string | null; // andar, capacidade, equipamentos…
  virtual: boolean;
}

export interface Reserva {
  id: number;
  salaId: number;
  titulo: string;
  data: string; // YYYY-MM-DD (horário de Brasília/Recife)
  inicio: string; // HH:MM
  fim: string; // HH:MM, sempre depois do início (mesmo dia)
  responsavel: string | null; // quem conduz
  publico: string | null; // "Para quem é" — ex.: "Servidores da SEGES"
  link: string | null; // reunião online (obrigatório em sala virtual; opcional = híbrido)
  serieId: number | null; // ocorrências de um evento que se repete compartilham a série
  criadoPor: number | null; // conta que reservou (pode editar/excluir)
  uid: string | null; // UID do evento quando veio de um .ics — reimportar não duplica
}

// Duas reservas da MESMA sala no MESMO dia conflitam se os intervalos se
// sobrepõem (encostar — uma termina 10:00, outra começa 10:00 — não conflita).
// Só vale para sala física: quem chama decide (ver repositório).
export function conflitoDe(reservas: Reserva[], r: Omit<Reserva, 'id'> & { id?: number }): Reserva | undefined {
  return reservas.find(
    (x) => x.id !== r.id && x.salaId === r.salaId && x.data === r.data && r.inicio < x.fim && x.inicio < r.fim,
  );
}

// ------------------------------------------------------------------ repetição
// O que a tela oferece, no espírito do "Repetir" do Google Agenda. A série é
// gerada de uma vez (cada data vira uma reserva comum com o mesmo serieId), então
// editar/cancelar UMA ocorrência é só editar/cancelar aquela reserva.
export const FREQUENCIAS = ['dias-uteis', 'semanal', 'quinzenal', 'mensal'] as const;
export type Frequencia = (typeof FREQUENCIAS)[number];
export const MAX_OCORRENCIAS = 260; // ~1 ano de dias úteis

const somarDias = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const diaDaSemana = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = domingo

// Datas da série, de `inicio` até `ate` (inclusive). Mensal repete o dia do mês
// e pula os meses que não o têm (31 de abril não existe) — como o Google.
export function datasDaSerie(inicio: string, freq: Frequencia, ate: string): string[] {
  const datas: string[] = [];
  if (freq === 'mensal') {
    const [y, m, d] = inicio.split('-').map(Number);
    for (let i = 0; ; i++) {
      const alvo = new Date(Date.UTC(y, m - 1 + i, d));
      if (alvo.getUTCDate() !== d) continue; // mês sem esse dia
      const iso = alvo.toISOString().slice(0, 10);
      if (iso > ate) break;
      datas.push(iso);
    }
    return datas;
  }
  const passo = freq === 'semanal' ? 7 : freq === 'quinzenal' ? 14 : 1;
  for (let iso = inicio; iso <= ate; iso = somarDias(iso, passo)) {
    if (freq === 'dias-uteis' && [0, 6].includes(diaDaSemana(iso))) continue;
    datas.push(iso);
  }
  return datas;
}

// ----------------------------------------------------------------- validação
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'hora no formato HH:MM');
export const dataSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'data no formato AAAA-MM-DD');
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((s) => s || null);

export const criarSalaSchema = z.object({
  nome: z.string().trim().min(1).max(80),
  descricao: textoOpcional(255).default(null),
  virtual: z.boolean().default(false),
});
export const atualizarSalaSchema = z
  .object({
    nome: z.string().trim().min(1).max(80),
    descricao: textoOpcional(255),
    virtual: z.boolean(),
  })
  .partial();

const reservaCampos = {
  salaId: z.number().int().positive(),
  titulo: z.string().trim().min(1).max(120),
  data: dataSchema,
  inicio: hora,
  fim: hora,
  responsavel: textoOpcional(120),
  publico: textoOpcional(200),
  link: z
    .string()
    .trim()
    .max(500)
    .regex(/^(https?:\/\/\S+)?$/, 'o link deve começar com https://')
    .nullable()
    .transform((s) => s || null),
};

// "fim depois do início" e "sala virtual exige link" são checados no
// repositório, depois de mesclar o PATCH — um lugar só para cada regra.
export const criarReservaSchema = z
  .object({
    ...reservaCampos,
    responsavel: reservaCampos.responsavel.default(null),
    publico: reservaCampos.publico.default(null),
    link: reservaCampos.link.default(null),
    repetir: z.object({ freq: z.enum(FREQUENCIAS), ate: dataSchema }).nullable().default(null),
  })
  .refine((r) => !r.repetir || r.repetir.ate > r.data, {
    message: 'a repetição deve terminar depois da primeira data',
    path: ['repetir', 'ate'],
  });

// Na edição a data é de UMA ocorrência; mudar a série inteira de dia não faz
// sentido (é outra série) — por isso `data` não vale com ?serie=1 (ver rota).
export const atualizarReservaSchema = z.object(reservaCampos).partial();

export type DadosNovaSala = z.infer<typeof criarSalaSchema>;
export type PatchSala = z.infer<typeof atualizarSalaSchema>;
export type DadosNovaReserva = Omit<z.infer<typeof criarReservaSchema>, 'repetir'>;
export type PatchReserva = z.infer<typeof atualizarReservaSchema>;
