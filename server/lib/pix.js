// Pix "copia e cola" (BR Code, padrão EMV do Banco Central) para o cardápio.
// Aqui só montamos o código com valor e identificador do pedido. A confirmação do pagamento vem do
// provedor (Mercado Pago, Asaas, Efí...) por aviso automático, ver /api/webhooks/pix no servidor.

const tlv = (id, valor) => `${id}${String(valor.length).padStart(2, '0')}${valor}`;

// CRC16 CCITT-FALSE (polinômio 0x1021, início 0xFFFF), exigido pelo BR Code.
export const crc16 = (texto) => {
  let crc = 0xffff;
  for (const byte of Buffer.from(texto, 'utf8')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
};

// O BR Code só aceita letras sem acento, números, espaço e poucos símbolos.
const limpar = (texto, max) => String(texto).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 .\-]/g, '').toUpperCase().trim().slice(0, max);

export const montarPix = ({ chave, valorCentavos, nome, cidade, identificador, descricao }) => {
  if (!chave) throw new Error('Chave Pix não configurada.');
  if (!Number.isInteger(valorCentavos) || valorCentavos <= 0) throw new Error('Valor inválido.');
  let conta = tlv('00', 'br.gov.bcb.pix') + tlv('01', chave);
  if (descricao) conta += tlv('02', limpar(descricao, 40));

  const txid = String(identificador ?? '***').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const semCrc =
    tlv('00', '01') +
    tlv('01', '12') + // uso único
    tlv('26', conta) +
    tlv('52', '0000') +
    tlv('53', '986') +
    tlv('54', (valorCentavos / 100).toFixed(2)) +
    tlv('58', 'BR') +
    tlv('59', limpar(nome, 25) || 'RESTAURANTE') +
    tlv('60', limpar(cidade, 15) || 'BRASIL') +
    tlv('62', tlv('05', txid)) +
    '6304';
  return semCrc + crc16(semCrc);
};
