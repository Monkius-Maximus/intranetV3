import { esc, escAttr } from './dom.js';

// Helpers de apresentação compartilhados pelos componentes da UI redesenhada.

export const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export const MESES_CURTOS = [
  'jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez',
];

const DIAS_SEMANA = [
  'Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado',
];

// Ícone Material Symbols. `size` em px; `color` opcional.
export function ico(nome, { size = 20, color = null, cls = '' } = {}) {
  const style = [`font-size:${size}px`, color ? `color:${color}` : ''].filter(Boolean).join(';');
  return `<span class="ico ${cls}" style="${style}">${esc(nome)}</span>`;
}

// Iniciais para os avatares (até 2 letras).
export function iniciais(nome) {
  const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

// Paleta estável para avatares — deriva do nome, então é consistente entre telas.
const AVATARES = [
  { bg: '#fde8ef', fg: '#b23c6e' },
  { bg: '#e6f0fb', fg: '#1e73be' },
  { bg: '#e8f6ee', fg: '#1f8a52' },
  { bg: '#fdf0e6', fg: '#c46a12' },
  { bg: '#f0ecfb', fg: '#6b3fd1' },
  { bg: '#e3f4f5', fg: '#0f7a86' },
];
export function corAvatar(chave) {
  const s = String(chave || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATARES[h % AVATARES.length];
}

// Avatar circular com iniciais.
export function avatar(nome, { size = 34, cor = null } = {}) {
  const c = cor || corAvatar(nome);
  const fs = Math.round(size * 0.4);
  return `<span class="avatar" style="width:${size}px;height:${size}px;font-size:${fs}px;background:${c.bg};color:${c.fg}">${esc(
    iniciais(nome),
  )}</span>`;
}

// "Quinta-feira, 9 de julho"
export function dataLonga(d = new Date()) {
  return `${DIAS_SEMANA[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()].toLowerCase()}`;
}

// Saudação conforme a hora.
export function saudacao(d = new Date()) {
  const h = d.getHours();
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

// Rótulo curto de data de criação de um aviso: "Hoje", "Ontem" ou "8 jul".
export function dataAviso(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hoje = new Date();
  const dia = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((dia(hoje) - dia(d)) / 86400000);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  return `${d.getDate()} ${MESES_CURTOS[d.getMonth()]}`;
}

// ------------------------------------------------------ texto formatado
// Formatação leve dos comunicados — a mesma que a barra do editor insere:
//   **negrito**   *itálico*   [texto](https://link)
//   linhas "- item" (lista) e "1. item" (lista numerada)
// Segurança: TUDO é escapado primeiro; só então as marcações viram tags.
// Links só para http(s), mailto ou caminhos do próprio site ("/…").
const URL_SEGURA = /^(https?:\/\/|mailto:|\/)/i;

function formatarLinha(s) {
  return esc(s)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, texto, url) =>
      URL_SEGURA.test(url)
        ? `<a href="${url.replace(/"/g, '&quot;')}" target="_blank" rel="noopener">${texto}</a>`
        : m,
    )
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
}

export function textoFormatado(texto) {
  let html = '';
  let lista = null; // 'ul' | 'ol' enquanto uma lista estiver aberta
  const fecharLista = () => {
    if (lista) html += `</${lista}>`;
    lista = null;
  };
  for (const linha of String(texto ?? '').split(/\r?\n/)) {
    const item = /^\s*([-*]|\d+[.)])\s+(.*)$/.exec(linha);
    if (item) {
      const tipo = /\d/.test(item[1]) ? 'ol' : 'ul';
      if (lista !== tipo) {
        fecharLista();
        html += `<${tipo}>`;
        lista = tipo;
      }
      html += `<li>${formatarLinha(item[2])}</li>`;
      continue;
    }
    fecharLista();
    if (linha.trim()) html += `<p>${formatarLinha(linha)}</p>`;
  }
  fecharLista();
  return html;
}

export { esc, escAttr };
