export const TASA_RETENCION = 0.154;

export function calcularTributario(monto, incluyeImpuesto = false) {
    const valor = Number(monto) || 0;
    if (incluyeImpuesto) {
        const total = Math.round(valor);
        const neto = Math.round(total * (1 - TASA_RETENCION));
        const iva = total - neto;
        return { neto, iva, total };
    }
    const neto = Math.round(valor);
    const total = Math.round(neto / (1 - TASA_RETENCION));
    const iva = total - neto;
    return { neto, iva, total };
}

export function formatearCLP(monto) {
    return new Intl.NumberFormat('es-CL', {
        style: 'currency',
        currency: 'CLP',
        maximumFractionDigits: 0
    }).format(Number(monto) || 0);
}