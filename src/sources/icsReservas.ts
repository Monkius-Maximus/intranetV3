import { Invalido } from '../domain/erros';

// Leitor de agenda .ics (iCalendar, RFC 5545) — o arquivo que o Google Agenda,
// o Outlook e afins exportam. Transforma cada VEVENT numa reserva de UM dia, no
// relógio de `fuso`. O que não cabe nesse molde é devolvido em `ignorados`, com
// o motivo, para a tela dizer exatamente o que ficou de fora.

export interface EventoIcs {
  uid: string | null;
  titulo: string;
  data: string; // YYYY-MM-DD
  inicio: string; // HH:MM
  fim: string; // HH:MM
  link: string | null; // reunião online (Google Meet vem em X-GOOGLE-CONFERENCE)
}

export interface IgnoradoIcs {
  titulo: string;
  data: string | null;
  motivo: string;
}

interface Propriedade {
  params: Record<string, string>;
  valor: string;
}

// Linhas "dobradas" (quebra seguida de espaço/tab) são uma linha só.
function desdobrar(texto: string): string[] {
  return texto.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
}

function lerPropriedade(linha: string): [string, Propriedade] | null {
  const m = /^([A-Za-z0-9-]+)((?:;[^:]*)?):(.*)$/.exec(linha);
  if (!m) return null;
  const params: Record<string, string> = {};
  for (const p of m[2].split(';').filter(Boolean)) {
    const [k, ...v] = p.split('=');
    params[k.toUpperCase()] = v.join('=').replace(/^"|"$/g, '');
  }
  return [m[1].toUpperCase(), { params, valor: m[3] }];
}

const desescapar = (s: string) => s.replace(/\\[nN]/g, ' ').replace(/\\([,;\\])/g, '$1').trim();

// Componentes do relógio de parede num fuso, para um instante (ms UTC).
function relogio(ms: number, fuso: string) {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const p = Object.fromEntries(partes.map((x) => [x.type, x.value]));
  return { data: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}`, segundos: Number(p.second), p };
}

// Instante (ms UTC) de um horário de parede num fuso: chuta como se fosse UTC
// e corrige pela diferença que o fuso mostra naquele momento.
function instanteNoFuso(y: number, mo: number, d: number, h: number, mi: number, s: number, fuso: string): number {
  const chute = Date.UTC(y, mo - 1, d, h, mi, s);
  const { p } = relogio(chute, fuso);
  const comoParede = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return chute - (comoParede - chute);
}

type Momento = { diaInteiro: true; data: string } | { diaInteiro: false; ms: number };

const isoData = (y: string, mo: string, d: string) => `${y}-${mo}-${d}`;

function lerMomento(prop: Propriedade, fuso: string): Momento {
  const v = prop.valor.trim();
  const soData = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (soData) return { diaInteiro: true, data: isoData(soData[1], soData[2], soData[3]) };
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if (!m) throw new Error(`data/hora ilegível (${v})`);
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  if (m[7] === 'Z') return { diaInteiro: false, ms: Date.UTC(y, mo - 1, d, h, mi, s) };
  // Com TZID: horário de parede daquele fuso. Sem nada ("flutuante"): o nosso.
  return { diaInteiro: false, ms: instanteNoFuso(y, mo, d, h, mi, s, prop.params.TZID ?? fuso) };
}

// DURATION (ex.: PT1H30M, P1D) em ms — usada quando falta DTEND.
function duracaoMs(v: string): number | null {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return null;
  const [w, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0));
  return ((((w * 7 + d) * 24 + h) * 60 + mi) * 60 + s) * 1000;
}

const proximoDia = (data: string) => new Date(Date.parse(`${data}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

function converter(props: Map<string, Propriedade>, fuso: string, hoje: string): EventoIcs | IgnoradoIcs {
  const titulo = desescapar(props.get('SUMMARY')?.valor ?? '') || '(sem título)';
  const ignorar = (motivo: string, data: string | null = null): IgnoradoIcs => ({ titulo, data, motivo });

  if (props.get('STATUS')?.valor.trim().toUpperCase() === 'CANCELLED') return ignorar('cancelado');
  if (props.has('RRULE') || props.has('RECURRENCE-ID')) return ignorar('evento recorrente (ainda não suportado)');
  const dtStart = props.get('DTSTART');
  if (!dtStart) return ignorar('sem data de início');

  let inicio: Momento;
  let fim: Momento | null = null;
  try {
    inicio = lerMomento(dtStart, fuso);
    const dtEnd = props.get('DTEND');
    if (dtEnd) fim = lerMomento(dtEnd, fuso);
  } catch (e) {
    const msg = e instanceof RangeError ? 'fuso horário desconhecido' : (e as Error).message;
    return ignorar(msg);
  }
  const uid = props.get('UID')?.valor.trim() || null;
  const link = /^https?:\/\/\S+$/.exec(props.get('X-GOOGLE-CONFERENCE')?.valor.trim() ?? '')?.[0] ?? null;

  // Dia inteiro: ocupa a sala o dia todo. DTEND é exclusivo (dia seguinte).
  if (inicio.diaInteiro) {
    const fimData = fim?.diaInteiro ? fim.data : proximoDia(inicio.data);
    if (fimData !== proximoDia(inicio.data)) return ignorar('dura mais de um dia', inicio.data);
    if (inicio.data < hoje) return ignorar('já passou', inicio.data);
    return { uid, titulo, data: inicio.data, inicio: '00:00', fim: '23:59', link };
  }

  let fimMs: number;
  if (fim && !fim.diaInteiro) fimMs = fim.ms;
  else {
    const dur = duracaoMs(props.get('DURATION')?.valor ?? '');
    if (dur === null) return ignorar('sem horário de término');
    fimMs = inicio.ms + dur;
  }
  const a = relogio(inicio.ms, fuso);
  const b = relogio(fimMs, fuso);
  // Termina exatamente à meia-noite do dia seguinte = vai até o fim do dia.
  const ateMeiaNoite = b.data === proximoDia(a.data) && b.hora === '00:00' && b.segundos === 0;
  if (b.data !== a.data && !ateMeiaNoite) return ignorar('atravessa a meia-noite', a.data);
  const fimHora = ateMeiaNoite ? '23:59' : b.hora;
  if (a.data < hoje) return ignorar('já passou', a.data);
  if (fimHora <= a.hora) return ignorar('termina antes de começar', a.data);
  return { uid, titulo, data: a.data, inicio: a.hora, fim: fimHora, link };
}

export function lerIcs(texto: string, fuso: string, hoje: string): { eventos: EventoIcs[]; ignorados: IgnoradoIcs[] } {
  const eventos: EventoIcs[] = [];
  const ignorados: IgnoradoIcs[] = [];
  let atual: Map<string, Propriedade> | null = null;
  let aninhado = 0; // VALARM e afins dentro do VEVENT: suas linhas não são do evento

  for (const linha of desdobrar(texto)) {
    if (/^BEGIN:VEVENT$/i.test(linha)) {
      atual = new Map();
      aninhado = 0;
    } else if (/^END:VEVENT$/i.test(linha) && atual) {
      const r = converter(atual, fuso, hoje);
      if ('motivo' in r) ignorados.push(r);
      else eventos.push(r);
      atual = null;
    } else if (atual && /^BEGIN:/i.test(linha)) aninhado += 1;
    else if (atual && /^END:/i.test(linha)) aninhado -= 1;
    else if (atual && aninhado === 0) {
      const prop = lerPropriedade(linha);
      if (prop && !atual.has(prop[0])) atual.set(prop[0], prop[1]);
    }
  }
  if (eventos.length === 0 && ignorados.length === 0 && !/BEGIN:VCALENDAR/i.test(texto)) {
    throw new Invalido('o arquivo não parece ser uma agenda .ics (falta BEGIN:VCALENDAR)');
  }
  return { eventos, ignorados };
}

// "Hoje" no fuso das reservas (a VM pode estar em UTC).
export function hojeNoFuso(fuso: string): string {
  return relogio(Date.now(), fuso).data;
}
