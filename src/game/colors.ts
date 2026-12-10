export type PaintFinish = 'gloss' | 'matte' | 'pearl';

export interface Ev3ColorSpec {
  code: 'ISG' | 'ISM' | 'SWP' | 'EBD' | 'AG3' | 'EBB' | 'ABP';
  nameKo: string;
  nameEn: string;
  finish: PaintFinish;
  finishLabelKo: string;
  bodyHex: string;
  highlightHex: string;
  shadowHex: string;
  swatchHex: string;
}

export const EV3_COLORS: readonly Ev3ColorSpec[] = [
  {
    code: 'ISG',
    nameKo: '아이보리 실버',
    nameEn: 'Ivory Silver',
    finish: 'gloss',
    finishLabelKo: '유광 메탈릭',
    bodyHex: '#E1DFD8',
    highlightHex: '#F7F5EF',
    shadowHex: '#A6ACB3',
    swatchHex: '#E0DED7'
  },
  {
    code: 'ISM',
    nameKo: '아이보리 매트 실버',
    nameEn: 'Ivory Matte Silver',
    finish: 'matte',
    finishLabelKo: '무광 매트',
    bodyHex: '#D3D1CA',
    highlightHex: '#E7E5DF',
    shadowHex: '#9BA0A6',
    swatchHex: '#D2D0C9'
  },
  {
    code: 'SWP',
    nameKo: '스노우 화이트 펄',
    nameEn: 'Snow White Pearl',
    finish: 'pearl',
    finishLabelKo: '화이트 펄',
    bodyHex: '#F2F4F7',
    highlightHex: '#FFFFFF',
    shadowHex: '#B8C0CC',
    swatchHex: '#F3F5F8'
  },
  {
    code: 'EBD',
    nameKo: '셰일 그레이',
    nameEn: 'Shale Grey',
    finish: 'gloss',
    finishLabelKo: '유광 메탈릭',
    bodyHex: '#6E7982',
    highlightHex: '#A6B2BC',
    shadowHex: '#434C54',
    swatchHex: '#6C7780'
  },
  {
    code: 'AG3',
    nameKo: '어벤쳐린 그린',
    nameEn: 'Aventurine Green',
    finish: 'gloss',
    finishLabelKo: '유광 메탈릭',
    bodyHex: '#B6C6B9',
    highlightHex: '#DBE6DD',
    shadowHex: '#849488',
    swatchHex: '#B4C5B7'
  },
  {
    code: 'EBB',
    nameKo: '프로스트 블루',
    nameEn: 'Frost Blue',
    finish: 'gloss',
    finishLabelKo: '유광 메탈릭',
    bodyHex: '#87ACC4',
    highlightHex: '#BDD9EB',
    shadowHex: '#557990',
    swatchHex: '#86ABC3'
  },
  {
    code: 'ABP',
    nameKo: '오로라 블랙 펄',
    nameEn: 'Aurora Black Pearl',
    finish: 'pearl',
    finishLabelKo: '블랙 펄',
    bodyHex: '#21262D',
    highlightHex: '#596370',
    shadowHex: '#0C0F14',
    swatchHex: '#1F242B'
  }
];

export const DEFAULT_COLOR_CODE: Ev3ColorSpec['code'] = 'ISG';

export function getColorByCode(code: string): Ev3ColorSpec {
  return EV3_COLORS.find((c) => c.code === code) ?? EV3_COLORS[0];
}
