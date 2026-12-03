import { describe, expect, it } from 'vitest';
import { datasDaSerie } from '../domain/sala';

describe('Datas de um evento que se repete', () => {
  it('mensal repete o dia do mês e pula os meses que não o têm', () => {
    expect(datasDaSerie('2031-01-31', 'mensal', '2031-06-30')).toEqual(['2031-01-31', '2031-03-31', '2031-05-31']);
  });

  it('quinzenal e dias úteis', () => {
    expect(datasDaSerie('2031-01-06', 'quinzenal', '2031-02-03')).toEqual(['2031-01-06', '2031-01-20', '2031-02-03']);
    // 2031-01-10 é sexta: pula sábado e domingo
    expect(datasDaSerie('2031-01-10', 'dias-uteis', '2031-01-14')).toEqual(['2031-01-10', '2031-01-13', '2031-01-14']);
  });
});
