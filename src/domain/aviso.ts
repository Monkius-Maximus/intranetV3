import { z } from 'zod';

// Categorias de comunicado — dirigem o color-coding dos cards na UI.
// (A cor em si é decisão de apresentação; o domínio guarda só a categoria.)
export const CATEGORIAS_AVISO = ['geral', 'ti', 'rh', 'urgente'] as const;
export type CategoriaAviso = (typeof CATEGORIAS_AVISO)[number];

// Anexo de comunicado. `arquivo` é o nome gerado no disco (data/uploads/);
// `nome` é o nome original mostrado/baixado.
export interface Anexo {
  id: number;
  nome: string;
  arquivo: string;
  tamanho: number; // bytes
}

export interface Aviso {
  id: number;
  title: string;
  body: string;
  pinned: boolean;
  categoria: CategoriaAviso;
  autor: string | null; // nome de quem publicou (denormalizado do token)
  anexos: Anexo[];
  createdBy: number | null;
  createdAt: string;
  // Agendamento: ISO em UTC. null = publicado no momento da criação. Antes da
  // hora, o comunicado só aparece para a gestão (GET /api/avisos/todos).
  publicarEm: string | null;
}

// Quando o comunicado passa (ou passou) a valer para o público.
export const dataDePublicacao = (a: Aviso): string => a.publicarEm ?? a.createdAt;
export const publicado = (a: Aviso, agora: number): boolean => Date.parse(dataDePublicacao(a)) <= agora;

// O conteúdo é opcional: um comunicado pode ser só título + imagem anexada
// (ex.: o cartaz da confraternização). Formatação leve no texto — ver
// textoFormatado() em public/js/core/ui.js.
export const criarAvisoSchema = z.object({
  title: z.string().trim().min(1).max(255),
  body: z.string().trim().max(5000).default(''),
  pinned: z.boolean().default(false),
  categoria: z.enum(CATEGORIAS_AVISO).default('geral'),
  publicarEm: z.iso.datetime().nullable().default(null),
});

// Atualização parcial: só o que vier é alterado (SEM defaults — senão um PATCH
// apagaria campos não enviados).
export const atualizarAvisoSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    body: z.string().trim().max(5000),
    pinned: z.boolean(),
    categoria: z.enum(CATEGORIAS_AVISO),
    publicarEm: z.iso.datetime().nullable(),
  })
  .partial();

export type DadosNovoAviso = z.infer<typeof criarAvisoSchema>;
export type PatchAviso = z.infer<typeof atualizarAvisoSchema>;
