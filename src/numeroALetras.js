// Convierte un número a letras en español (para la cuenta de cobro).
const UNIDADES = ['', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ',
  'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE', 'VEINTE',
  'VEINTIÚN', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISÉIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
const DECENAS = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
const CENTENAS = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];

function menorMil(n) {
  if (n === 0) return '';
  if (n === 100) return 'CIEN';
  const c = Math.floor(n / 100);
  const r = n % 100;
  let t = CENTENAS[c];
  if (r) {
    let s;
    if (r < 30) s = UNIDADES[r];
    else s = DECENAS[Math.floor(r / 10)] + (r % 10 ? ' Y ' + UNIDADES[r % 10] : '');
    t = (t ? t + ' ' : '') + s;
  }
  return t;
}

function numeroALetras(valor) {
  let n = Math.floor(Math.abs(Number(valor) || 0));
  if (n === 0) return 'CERO';
  const partes = [];
  const millones = Math.floor(n / 1e6);
  const miles = Math.floor((n % 1e6) / 1000);
  const resto = n % 1000;
  if (millones) {
    if (millones === 1) partes.push('UN MILLÓN');
    else {
      const mm = Math.floor(millones / 1000), mr = millones % 1000;
      let t = '';
      if (mm) t += (mm === 1 ? 'MIL' : menorMil(mm) + ' MIL');
      if (mr) t += (t ? ' ' : '') + menorMil(mr);
      partes.push(t + ' MILLONES');
    }
  }
  if (miles) partes.push(miles === 1 ? 'MIL' : menorMil(miles) + ' MIL');
  if (resto) partes.push(menorMil(resto));
  let texto = partes.join(' ');
  if (resto === 0 && miles === 0 && millones) texto += ' DE';
  return texto.replace(/\s+/g, ' ').trim();
}

module.exports = { numeroALetras };
