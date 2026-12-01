import { api } from '../core/api.js';
import { acaoAdmin } from '../core/dom.js';
import { dataLonga, esc, escAttr, ico } from '../core/ui.js';

// Salas de reunião — o quadro do dia. Uma coluna por sala: a trilha verde é o
// tempo livre; os blocos cinza, os eventos. Salas VIRTUAIS (Meet, Teams…) não
// têm conflito de horário: eventos simultâneos aparecem lado a lado, cada um
// com o botão "Entrar". Ao lado, "Reserve uma sala" (quem tem login de gestão)
// e os próximos eventos. Repinta a cada 30 s — serve de painel numa TV.

const PX_HORA = 46; // altura de uma hora na trilha
const pad = (n) => String(n).padStart(2, '0');
const isoDe = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dataDe = (iso) => new Date(`${iso}T12:00:00`);
const somarDias = (iso, n) => {
  const d = dataDe(iso);
  d.setDate(d.getDate() + n);
  return isoDe(d);
};
const minutos = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const horaAgora = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const dataBR = (iso) => iso.split('-').reverse().join('/');

const REPETICOES = [
  ['', 'Não se repete'],
  ['dias-uteis', 'Todo dia útil (seg a sex)'],
  ['semanal', 'Toda semana, no mesmo dia'],
  ['quinzenal', 'A cada 2 semanas'],
  ['mensal', 'Todo mês, no mesmo dia'],
];

// Quem pode mexer num evento (o servidor impõe a mesma regra).
const podeGerir = (r, ctx) => ctx.admin || (ctx.gestao && r.criadoPor === ctx.usuario?.id);
// No quadro, só o ícone (cabe em bloco curto); na lista, o texto inteiro.
const botaoEntrar = (r, texto = '') =>
  r.link
    ? `<a class="entrar" href="${escAttr(r.link)}" target="_blank" rel="noopener" title="Entrar na reunião">${ico('open_in_new', { size: 14 })}${texto ? ` ${texto}` : ''}</a>`
    : '';

// Eventos simultâneos (só em sala virtual) dividem a largura: cada um vai para
// a primeira "faixa" livre naquele horário.
function emFaixas(lista) {
  const fimDaFaixa = [];
  const itens = lista.map((r) => {
    let faixa = fimDaFaixa.findIndex((fim) => fim <= r.inicio);
    if (faixa < 0) faixa = fimDaFaixa.push(r.fim) - 1;
    else fimDaFaixa[faixa] = r.fim;
    return { r, faixa };
  });
  return { itens, total: Math.max(1, fimDaFaixa.length) };
}

export function renderSalas(el, ctx) {
  let dia = isoDe(new Date());

  async function pintar() {
    const hoje = isoDe(new Date());
    const agora = horaAgora();
    const [salas, doDia, futuras] = await Promise.all([
      api('/salas'),
      api(`/reservas?de=${dia}&ate=${dia}`),
      api(`/reservas?de=${hoje}`),
    ]);
    const salaPorId = new Map(salas.map((s) => [s.id, s]));
    const ehHoje = dia === hoje;

    // Janela de horas: 07h–20h, alargada se houver evento fora dela.
    const h0 = Math.min(7, ...doDia.map((r) => Math.floor(minutos(r.inicio) / 60)));
    const h1 = Math.max(20, ...doDia.map((r) => Math.ceil(minutos(r.fim) / 60)));
    const y = (hora) => ((minutos(hora) - h0 * 60) * PX_HORA) / 60;
    const alturaTrilha = (h1 - h0) * PX_HORA;

    const regua = Array.from({ length: h1 - h0 + 1 }, (_, i) => `<span style="top:${i * PX_HORA}px">${pad(h0 + i)}h</span>`).join('');

    const coluna = (s) => {
      const doSala = doDia.filter((r) => r.salaId === s.id);
      const atual = ehHoje ? doSala.find((r) => r.inicio <= agora && agora < r.fim) : null;
      const proxima = doSala.find((r) => !ehHoje || r.inicio > agora);
      const status = atual
        ? `<span class="sala-st ocupada">${s.virtual ? 'Acontecendo' : 'Em uso'}</span> ${esc(atual.titulo)}`
        : proxima
          ? `<span class="sala-st">${proxima.inicio}</span> ${esc(proxima.titulo)}`
          : `<span class="sala-st livre">${doSala.length ? 'Livre pelo resto do dia' : 'Não reservado'}</span>`;
      const { itens, total } = emFaixas(doSala);
      const blocos = itens
        .map(({ r, faixa }) => {
          const altura = Math.max(22, y(r.fim) - y(r.inicio));
          const dica = [`${r.inicio}–${r.fim}`, r.titulo, r.publico && `Para: ${r.publico}`, r.responsavel].filter(Boolean).join(' · ');
          const largura = `(100% - 8px) / ${total}`;
          const estilo = `top:${y(r.inicio)}px;height:${altura}px;left:calc(4px + ${faixa} * ${largura});width:calc(${largura} - ${total > 1 ? 3 : 0}px)`;
          const editavel = podeGerir(r, ctx);
          return `<div class="reserva-bloco ${editavel ? 'editavel' : ''} ${r.link ? 'com-link' : ''}" data-id="${r.id}" style="${estilo}"
              title="${escAttr(dica)}${editavel ? ' (clique para editar)' : ''}" ${editavel ? 'role="button" tabindex="0"' : ''}>
            <span class="h">${r.inicio}–${r.fim}${r.serieId ? ` ${ico('event', { size: 13 })}` : ''}</span>
            <span class="t">${esc(r.titulo)}</span>
            ${r.publico ? `<span class="r">Para: ${esc(r.publico)}</span>` : ''}
            ${r.responsavel ? `<span class="r">${esc(r.responsavel)}</span>` : ''}
            ${botaoEntrar(r)}
          </div>`;
        })
        .join('');
      const linhaAgora =
        ehHoje && agora >= hhmm(h0 * 60) && agora <= hhmm(h1 * 60) ? `<div class="agora" style="top:${y(agora)}px"></div>` : '';
      return `<div class="sala-col">
        <div class="sala-cab" title="${escAttr(s.descricao || '')}">
          <div class="n"><span class="nome">${esc(s.nome)}</span>${s.virtual ? '<span class="tag-virtual">virtual</span>' : ''}</div>
          <div class="s">${status}</div></div>
        <div class="sala-trilha ${s.virtual ? 'virtual' : ''} ${ctx.gestao ? 'clicavel' : ''}" data-sala="${s.id}" style="height:${alturaTrilha}px"
          ${ctx.gestao ? 'title="Clique num horário livre para reservar"' : ''}>${blocos}${linhaAgora}</div>
      </div>`;
    };

    const proximos = futuras.filter((r) => r.data > hoje || r.fim > agora).slice(0, 8);
    const listaProximos = proximos.length
      ? proximos
          .map(
            (r) => `<li><div class="q">${r.data === hoje ? 'Hoje' : dataBR(r.data).slice(0, 5)} · ${r.inicio}–${r.fim}</div>
              <div class="t">${esc(r.titulo)}</div>
              <div class="s">${esc(salaPorId.get(r.salaId)?.nome ?? '')}${r.publico ? ` · Para: ${esc(r.publico)}` : ''}</div>
              ${botaoEntrar(r, 'Entrar na reunião')}</li>`,
          )
          .join('')
      : '<li class="vazio">Nenhum evento marcado.</li>';

    el.innerHTML = `
      <div class="salas-head">
        <h1 class="page-title">Salas de reunião</h1>
        ${ctx.admin ? `<button class="btn btn-ghost gerenciar-salas">${ico('apartment', { size: 18 })} Gerenciar salas</button>` : ''}
      </div>
      <div class="salas-nav">
        <button class="btn btn-ghost dia-anterior">${ico('chevron_left', { size: 18 })} Dia anterior</button>
        <div class="salas-data">
          <strong>${dataBR(dia)}</strong><span>${esc(dataLonga(dataDe(dia)).split(',')[0])}</span>
          ${ehHoje ? `<span class="relogio">${agora} h</span>` : '<button class="link-ver ir-hoje">voltar para hoje</button>'}
        </div>
        <button class="btn btn-ghost prox-dia">Próximo dia ${ico('chevron_right', { size: 18 })}</button>
      </div>
      <div class="salas-layout">
        ${
          salas.length
            ? `<div class="salas-quadro"><div class="salas-regua" style="height:${alturaTrilha}px">${regua}</div>${salas.map(coluna).join('')}</div>`
            : `<div class="card"><p class="empty">Nenhuma sala cadastrada.${ctx.admin ? ' Use "Gerenciar salas" para criar.' : ''}</p></div>`
        }
        <aside class="salas-lado">
          ${
            ctx.gestao
              ? `<button class="btn btn-primary reservar" ${salas.length ? '' : 'disabled'}>${ico('add', { size: 18 })} Reserve uma sala</button>`
              : '<p class="hint">Para reservar, entre com sua conta de gestão.</p>'
          }
          <div class="side-card"><div class="title">Próximos eventos</div><ul class="proximos">${listaProximos}</ul></div>
        </aside>
      </div>`;

    el.querySelector('.dia-anterior').addEventListener('click', () => irPara(somarDias(dia, -1)));
    el.querySelector('.prox-dia').addEventListener('click', () => irPara(somarDias(dia, 1)));
    el.querySelector('.ir-hoje')?.addEventListener('click', () => irPara(hoje));
    el.querySelector('.gerenciar-salas')?.addEventListener('click', () => abrirGestaoSalas(ctx, pintar));
    el.querySelector('.reservar')?.addEventListener('click', () =>
      abrirEvento(ctx, salas, { salaId: salas[0]?.id, data: dia, inicio: '09:00', fim: '10:00' }, pintar),
    );
    el.querySelectorAll('.reserva-bloco.editavel').forEach((b) => {
      const abrir = (e) => {
        if (e.target.closest('a')) return; // "Entrar" abre a reunião, não o editor
        const r = doDia.find((x) => String(x.id) === b.dataset.id);
        if (r) abrirEvento(ctx, salas, r, pintar);
      };
      b.addEventListener('click', abrir);
      b.addEventListener('keydown', (e) => e.key === 'Enter' && abrir(e));
    });
    // Clique num trecho livre da trilha: evento começando ali (de meia em meia hora).
    el.querySelectorAll('.sala-trilha.clicavel').forEach((t) =>
      t.addEventListener('click', (e) => {
        if (e.target !== t) return;
        const ini = Math.min(h0 * 60 + Math.floor((e.offsetY / PX_HORA) * 2) * 30, 23 * 60);
        abrirEvento(ctx, salas, { salaId: Number(t.dataset.sala), data: dia, inicio: hhmm(ini), fim: hhmm(ini + 60) }, pintar);
      }),
    );
  }

  function irPara(novoDia) {
    dia = novoDia;
    pintar();
  }

  // Relógio, linha do "agora" e eventos novos: repinta a cada 30 s enquanto a
  // tela estiver aberta (ao trocar de tela o elemento sai do DOM e o timer para).
  const timer = setInterval(() => {
    if (!el.isConnected) clearInterval(timer);
    else if (!document.querySelector('.overlay')) pintar();
  }, 30000);

  return pintar();
}

// ------------------------------------------------------- criar/editar evento
function abrirEvento(ctx, salas, r, aoSalvar) {
  const edicao = Boolean(r.id);
  const daSerie = edicao && r.serieId !== null;
  const ov = document.createElement('div');
  ov.className = 'overlay center';
  ov.innerHTML = `
    <div class="modal modal-form" role="dialog" aria-modal="true">
      <h3>${edicao ? 'Editar evento' : 'Novo evento'}</h3>
      <div class="field"><label>Título</label><input name="titulo" maxlength="120" value="${escAttr(r.titulo ?? '')}" placeholder="Ex.: Reunião de planejamento" /></div>
      <div class="field"><label>Sala</label>
        <select name="salaId">${salas
          .map((s) => `<option value="${s.id}" ${s.id === r.salaId ? 'selected' : ''}>${esc(s.nome)}${s.virtual ? ' (virtual)' : ''}</option>`)
          .join('')}</select></div>
      <div class="linha-3">
        <div class="field"><label>Data</label><input name="data" type="date" value="${escAttr(r.data)}" /></div>
        <div class="field"><label>Início</label><input name="inicio" type="time" step="300" value="${escAttr(r.inicio)}" /></div>
        <div class="field"><label>Fim</label><input name="fim" type="time" step="300" value="${escAttr(r.fim)}" /></div>
      </div>
      ${
        edicao
          ? ''
          : `<div class="linha-2">
              <div class="field"><label>Repetir</label><select name="freq">${REPETICOES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>
              <div class="field campo-ate" hidden><label>Até</label><input name="ate" type="date" /></div>
            </div>`
      }
      <div class="field"><label class="rot-link">Link da reunião</label>
        <input name="link" maxlength="500" value="${escAttr(r.link ?? '')}" placeholder="https://meet.google.com/…" />
        <div class="hint dica-link"></div></div>
      <div class="field"><label>Para quem é este evento? (opcional)</label>
        <input name="publico" maxlength="200" value="${escAttr(r.publico ?? '')}" placeholder="Ex.: Todos os servidores · Equipe da SEGES · Gestores" /></div>
      <div class="field"><label>Responsável (opcional)</label><input name="responsavel" maxlength="120"
        value="${escAttr(r.responsavel ?? (edicao ? '' : ctx.usuario?.name ?? ''))}" /></div>
      ${
        daSerie
          ? `<div class="escopo">Este evento se repete. Aplicar a:
              <label><input type="radio" name="escopo" value="este" checked /> só este</label>
              <label><input type="radio" name="escopo" value="serie" /> este e os seguintes</label></div>`
          : ''
      }
      <div class="modal-actions">
        ${edicao ? `<button class="btn btn-ghost excluir" style="color:var(--danger)">${ico('delete', { size: 17 })} Cancelar evento</button>` : ''}
        <button class="btn btn-ghost fechar">Voltar</button>
        <button class="btn btn-primary salvar">${ico('check', { size: 17 })} ${edicao ? 'Salvar' : 'Criar'}</button>
      </div>
    </div>`;
  document.body.appendChild(ov);
  const fechar = () => ov.remove();
  ov.addEventListener('mousedown', (e) => {
    if (e.target === ov) fechar();
  });
  ov.querySelector('.fechar').addEventListener('click', fechar);
  ov.querySelector('[name=titulo]').focus();
  const v = (n) => ov.querySelector(`[name=${n}]`).value.trim();
  const escopoSerie = () => ov.querySelector('[name=escopo]:checked')?.value === 'serie';

  // Sala virtual: o link é obrigatório; sala física: opcional (reunião híbrida).
  const salaSelect = ov.querySelector('[name=salaId]');
  const ajustarLink = () => {
    const virtual = salas.find((s) => String(s.id) === salaSelect.value)?.virtual;
    ov.querySelector('.rot-link').textContent = virtual ? 'Link da reunião (obrigatório)' : 'Link da reunião (opcional)';
    ov.querySelector('.dica-link').textContent = virtual
      ? 'Sala virtual: cada evento traz o próprio link; vários podem acontecer ao mesmo tempo.'
      : 'Preencha se a reunião também for online (híbrida).';
  };
  salaSelect.addEventListener('change', ajustarLink);
  ajustarLink();
  ov.querySelector('[name=freq]')?.addEventListener('change', (e) => {
    ov.querySelector('.campo-ate').hidden = !e.target.value;
  });

  ov.querySelector('.salvar').addEventListener('click', () => {
    const corpo = {
      salaId: Number(v('salaId')),
      titulo: v('titulo'),
      data: v('data'),
      inicio: v('inicio'),
      fim: v('fim'),
      link: v('link') || null,
      publico: v('publico') || null,
      responsavel: v('responsavel') || null,
    };
    if (!corpo.titulo || !corpo.data || !corpo.inicio || !corpo.fim) {
      alert('Preencha título, data, início e fim.');
      return;
    }
    const freq = ov.querySelector('[name=freq]')?.value;
    if (freq) {
      if (!v('ate')) {
        alert('Informe até quando o evento se repete.');
        return;
      }
      corpo.repetir = { freq, ate: v('ate') };
    }
    const serie = escopoSerie();
    if (serie) {
      if (corpo.data !== r.data) {
        alert('Para mudar a data, escolha "só este" — cada ocorrência da série tem a sua data.');
        return;
      }
      delete corpo.data;
    }
    acaoAdmin(ctx, async () => {
      if (edicao) {
        await api(`/reservas/${r.id}${serie ? '?serie=1' : ''}`, { method: 'PUT', body: JSON.stringify(corpo) });
      } else {
        const res = await api('/reservas', { method: 'POST', body: JSON.stringify(corpo) });
        if (res.conflitos.length) alert(resumoSerie(res));
      }
      fechar();
      await aoSalvar();
    });
  });

  ov.querySelector('.excluir')?.addEventListener('click', () => {
    const serie = escopoSerie();
    if (!confirm(serie ? `Cancelar "${r.titulo}" deste dia em diante?` : `Cancelar o evento "${r.titulo}" de ${dataBR(r.data)}?`)) return;
    acaoAdmin(ctx, async () => {
      await api(`/reservas/${r.id}${serie ? '?serie=1' : ''}`, { method: 'DELETE' });
      fechar();
      await aoSalvar();
    });
  });
}

// Série criada com datas de fora: diz quais e por quê.
function resumoSerie(res) {
  const linhas = [`${res.criadas.length} data(s) reservada(s).`, '', 'Ficaram de fora por conflito:'];
  for (const c of res.conflitos.slice(0, 8)) linhas.push(`• ${dataBR(c.data)} — ${c.motivo}`);
  if (res.conflitos.length > 8) linhas.push(`• … e mais ${res.conflitos.length - 8}`);
  return linhas.join('\n');
}

// -------------------------------------------------------- gerenciar salas
// Drawer do admin: criar, renomear, marcar como virtual, excluir e importar a
// agenda (.ics) de cada sala.
function abrirGestaoSalas(ctx, aoMudar) {
  let mudou = false;
  let salaImportando = null;
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `
    <div class="drawer" role="dialog" aria-modal="true">
      <div class="drawer-head">
        <div><h2>Salas</h2><p>Salas físicas e virtuais (Meet, Teams…). O clipe importa a agenda de uma sala (.ics do Google Agenda / Outlook).</p></div>
        <button class="drawer-close" title="Fechar">${ico('close', { size: 22 })}</button>
      </div>
      <div class="drawer-body" id="salas-lista"></div>
      <div class="drawer-foot" style="flex-direction:column;align-items:stretch;gap:8px">
        <div class="lbl" style="font-size:12px;font-weight:600;color:var(--muted-2)">Nova sala</div>
        <div style="display:flex;gap:8px">
          <input name="ns-nome" placeholder="Nome (ex.: Sala 101)" maxlength="80" class="input-inline" style="width:150px" />
          <input name="ns-desc" placeholder="Descrição (opcional)" maxlength="255" class="input-inline" style="flex:1;min-width:0" />
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <label class="check-virtual"><input type="checkbox" name="ns-virtual" /> Sala virtual (Meet, Teams…)</label>
          <span style="flex:1"></span>
          <button class="btn btn-primary btn-sm criar-sala">${ico('add', { size: 16 })} Criar</button>
        </div>
      </div>
      <input type="file" id="ics-arquivo" accept=".ics" style="display:none" />
    </div>`;
  document.body.appendChild(ov);

  const fechar = async () => {
    ov.remove();
    if (mudou) await aoMudar();
  };
  ov.addEventListener('mousedown', (e) => {
    if (e.target === ov) fechar();
  });
  ov.querySelector('.drawer-close').addEventListener('click', fechar);

  async function pintar() {
    const salas = await api('/salas');
    const lista = ov.querySelector('#salas-lista');
    lista.innerHTML = salas.length
      ? salas
          .map(
            (s) => `<div class="setor-row" data-id="${s.id}">
              <span class="badge-role setor">${ico(s.virtual ? 'link' : 'apartment', { size: 15 })}</span>
              <div class="meta"><div class="t">${esc(s.nome)}${s.virtual ? ' <span class="tag-virtual">virtual</span>' : ''}</div>
                <div class="s">${esc(s.descricao || '—')}</div></div>
              <button class="row-btn imp" data-id="${s.id}" title="Importar agenda (.ics) para esta sala">${ico('attach_file', { size: 18 })}</button>
              <button class="row-btn ed" data-id="${s.id}" title="Editar">${ico('edit', { size: 18 })}</button>
              <button class="row-btn danger del" data-id="${s.id}" title="Excluir">${ico('delete', { size: 18 })}</button>
            </div>`,
          )
          .join('')
      : '<p class="empty">Nenhuma sala ainda.</p>';

    const sala = (b) => salas.find((x) => String(x.id) === b.dataset.id);
    lista.querySelectorAll('.del').forEach((b) =>
      b.addEventListener('click', () => {
        const s = sala(b);
        if (!confirm(`Excluir a sala ${s.nome}? Os eventos dela também serão apagados.`)) return;
        acaoAdmin(ctx, async () => {
          const r = await api(`/salas/${s.id}`, { method: 'DELETE' });
          mudou = true;
          if (r.reservasRemovidas) alert(`${r.reservasRemovidas} evento(s) apagado(s) junto.`);
          await pintar();
        });
      }),
    );
    lista.querySelectorAll('.imp').forEach((b) =>
      b.addEventListener('click', () => {
        salaImportando = sala(b);
        ov.querySelector('#ics-arquivo').click();
      }),
    );
    lista.querySelectorAll('.ed').forEach((b) =>
      b.addEventListener('click', () => {
        const s = sala(b);
        const row = lista.querySelector(`.setor-row[data-id="${s.id}"]`);
        row.style.flexWrap = 'wrap';
        row.innerHTML = `
          <input name="e-nome" value="${escAttr(s.nome)}" maxlength="80" class="input-inline" style="width:130px" />
          <input name="e-desc" value="${escAttr(s.descricao || '')}" placeholder="Descrição" maxlength="255" class="input-inline" style="flex:1;min-width:0" />
          <button class="row-btn ok" title="Salvar">${ico('check', { size: 18 })}</button>
          <button class="row-btn cancel" title="Cancelar">${ico('close', { size: 18 })}</button>
          <label class="check-virtual" style="flex-basis:100%"><input type="checkbox" name="e-virtual" ${s.virtual ? 'checked' : ''} /> Sala virtual (Meet, Teams…)</label>`;
        row.querySelector('.cancel').addEventListener('click', pintar);
        row.querySelector('.ok').addEventListener('click', () => {
          const nome = row.querySelector('[name=e-nome]').value.trim();
          const descricao = row.querySelector('[name=e-desc]').value.trim() || null;
          const virtual = row.querySelector('[name=e-virtual]').checked;
          if (!nome) {
            alert('O nome da sala não pode ficar em branco.');
            return;
          }
          acaoAdmin(ctx, async () => {
            await api(`/salas/${s.id}`, { method: 'PUT', body: JSON.stringify({ nome, descricao, virtual }) });
            mudou = true;
            await pintar();
          });
        });
      }),
    );
  }

  const inputIcs = ov.querySelector('#ics-arquivo');
  inputIcs.addEventListener('change', () => {
    const arquivo = inputIcs.files[0];
    inputIcs.value = '';
    if (!arquivo || !salaImportando) return;
    const fd = new FormData();
    fd.append('arquivo', arquivo);
    acaoAdmin(ctx, async () => {
      const r = await api(`/salas/${salaImportando.id}/importar`, { method: 'POST', body: fd });
      mudou = true;
      alert(resumoImportacao(salaImportando.nome, r));
    });
  });

  ov.querySelector('.criar-sala').addEventListener('click', () => {
    const nome = ov.querySelector('[name=ns-nome]').value.trim();
    const descricao = ov.querySelector('[name=ns-desc]').value.trim() || null;
    const virtual = ov.querySelector('[name=ns-virtual]').checked;
    if (!nome) {
      alert('Informe o nome da sala.');
      return;
    }
    acaoAdmin(ctx, async () => {
      await api('/salas', { method: 'POST', body: JSON.stringify({ nome, descricao, virtual }) });
      ov.querySelector('[name=ns-nome]').value = '';
      ov.querySelector('[name=ns-desc]').value = '';
      ov.querySelector('[name=ns-virtual]').checked = false;
      mudou = true;
      await pintar();
    });
  });

  pintar();
}

// "12 importadas; ficaram de fora: 30 já passou, 2 recorrentes…" — agrupado
// por motivo, com os conflitos nomeados (são os que pedem ação de alguém).
function resumoImportacao(nomeSala, r) {
  const porMotivo = new Map();
  for (const i of r.ignorados) {
    const k = i.motivo.startsWith('conflito') ? 'conflito com evento existente' : i.motivo;
    porMotivo.set(k, (porMotivo.get(k) ?? 0) + 1);
  }
  const linhas = [`${nomeSala}: ${r.importadas} evento(s) importado(s).`];
  if (porMotivo.size) {
    linhas.push('', 'Ficaram de fora:');
    for (const [motivo, n] of porMotivo) linhas.push(`• ${n} — ${motivo}`);
  }
  const conflitos = r.ignorados.filter((i) => i.motivo.startsWith('conflito'));
  if (conflitos.length) {
    linhas.push('', 'Conflitos (resolva à mão):');
    for (const c of conflitos.slice(0, 6)) linhas.push(`• ${dataBR(c.data)} — ${c.titulo}`);
    if (conflitos.length > 6) linhas.push(`• … e mais ${conflitos.length - 6}`);
  }
  return linhas.join('\n');
}
