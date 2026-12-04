const TASA_IVA = 0.19;

export function calcularTributario(monto, incluyeIva = false) {
    const valor = Number(monto) || 0;
    if (incluyeIva) {
        const neto = Math.round(valor / (1 + TASA_IVA));
        const iva = valor - neto;
        return { neto, iva, total: valor };
    }
    const neto = Math.round(valor);
    const iva = Math.round(neto * TASA_IVA);
    return { neto, iva, total: neto + iva };
}

export function formatearCLP(valor) {
    return new Intl.NumberFormat('es-CL', {
        style: 'currency',
        currency: 'CLP',
        maximumFractionDigits: 0
    }).format(valor);
}