/** Cédula y RUC de Ecuador. */

export const ECUADOR_PROVINCE_CODES: Record<string, string> = {
  '01': 'Azuay',
  '02': 'Bolívar',
  '03': 'Cañar',
  '04': 'Carchi',
  '05': 'Cotopaxi',
  '06': 'Chimborazo',
  '07': 'El Oro',
  '08': 'Esmeraldas',
  '09': 'Guayas',
  '10': 'Imbabura',
  '11': 'Loja',
  '12': 'Los Ríos',
  '13': 'Manabí',
  '14': 'Morona Santiago',
  '15': 'Napo',
  '16': 'Pastaza',
  '17': 'Pichincha',
  '18': 'Tungurahua',
  '19': 'Zamora Chinchipe',
  '20': 'Galápagos',
  '21': 'Sucumbíos',
  '22': 'Orellana',
  '23': 'Santo Domingo de los Tsáchilas',
  '24': 'Santa Elena',
  '30': 'Ecuatorianos en el exterior',
};

export function checkModulo10(tenDigits: string): boolean {
  const coeffs = [2, 1, 2, 1, 2, 1, 2, 1, 2];
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    const prod = Number(tenDigits[i]) * coeffs[i];
    sum += prod >= 10 ? prod - 9 : prod;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(tenDigits[9]);
}

export function checkModulo11(digits: string, coeffs: number[], checkIndex: number): boolean {
  let sum = 0;
  for (let i = 0; i < coeffs.length; i += 1) {
    sum += Number(digits[i]) * coeffs[i];
  }
  const mod = sum % 11;
  const check = mod === 0 ? 0 : 11 - mod;
  return check === Number(digits[checkIndex]);
}

export function validateEcuadorId(rawId: string): {
  valid: boolean;
  normalized: string;
  type: string;
  province_code: string | null;
  province_name: string | null;
  reason: string;
} {
  const id = rawId.replace(/\D+/g, '');
  const len = id.length;

  if (len !== 10 && len !== 13) {
    return {
      valid: false,
      normalized: id,
      type: 'desconocido',
      province_code: null,
      province_name: null,
      reason: 'Debe tener 10 dígitos (Cédula) o 13 dígitos (RUC).',
    };
  }

  const provCode = id.slice(0, 2);
  const provNum = Number(provCode);
  if ((provNum < 1 || provNum > 24) && provNum !== 30) {
    return {
      valid: false,
      normalized: id,
      type: len === 13 ? 'ruc' : 'cedula',
      province_code: provCode,
      province_name: null,
      reason: 'Código provincial inicial fuera de rango Ecuador (01-24 o 30).',
    };
  }

  const provName = ECUADOR_PROVINCE_CODES[provCode] || null;
  if (len === 13 && id.slice(10, 13) === '000') {
    return {
      valid: false,
      normalized: id,
      type: 'ruc',
      province_code: provCode,
      province_name: provName,
      reason: 'Número de establecimiento RUC inválido (000).',
    };
  }

  const third = Number(id[2]);
  if (third < 6) {
    const ok = checkModulo10(id.slice(0, 10));
    return {
      valid: ok,
      normalized: id,
      type: len === 13 ? 'ruc_persona_natural' : 'cedula',
      province_code: provCode,
      province_name: provName,
      reason: ok ? 'Dígito verificador Módulo 10 válido.' : 'Dígito verificador Módulo 10 inválido.',
    };
  }

  if (len === 13 && third === 6) {
    const ok = checkModulo11(id, [3, 2, 7, 6, 5, 4, 3, 2], 8);
    return {
      valid: ok,
      normalized: id,
      type: 'ruc_sector_publico',
      province_code: provCode,
      province_name: provName,
      reason: ok ? 'RUC sector público válido (Módulo 11).' : 'Dígito verificador RUC público inválido.',
    };
  }

  if (len === 13 && third === 9) {
    const ok = checkModulo11(id, [4, 3, 2, 7, 6, 5, 4, 3, 2], 9);
    return {
      valid: ok,
      normalized: id,
      type: 'ruc_sociedad_privada',
      province_code: provCode,
      province_name: provName,
      reason: ok ? 'RUC sociedad/ONG válido (Módulo 11).' : 'Dígito verificador RUC sociedad inválido.',
    };
  }

  return {
    valid: false,
    normalized: id,
    type: 'ruc',
    province_code: provCode,
    province_name: provName,
    reason: 'Estructura de tercer dígito no reconocida para Ecuador.',
  };
}
