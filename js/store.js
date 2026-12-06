import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabaseClient.js';

function normalizarRut(rut) {
    return (rut || '').replace(/\./g, '').replace(/\s+/g, '').toUpperCase().trim();
}

export async function obtenerDB() {
    const [resCli, resSrv, resQuim, resAg, resPerf, resMsg] = await Promise.all([
        supabase.from('clientes').select('*').order('created_at', { ascending: true }),
        supabase.from('servicios').select('*').order('created_at', { ascending: true }),
        supabase.from('quimicos').select('*').order('created_at', { ascending: true }),
        supabase.from('agenda').select('*').order('fecha', { ascending: true }),
        supabase.from('perfiles').select('*').order('created_at', { ascending: true }),
        supabase.from('mensajes_clientes').select('*').order('created_at', { ascending: false })
    ]);

    return {
        clientes: (resCli.data || []).map(c => ({
            id: c.id,
            nombre: c.nombre,
            rut: c.rut,
            tipoDocumento: c.tipo_documento,
            telefono: c.telefono,
            direccion: c.direccion,
            diaMantencion: c.dia_mantencion || '',
            valorMantencionNeto: Number(c.valor_mantencion_neto) || 0,
            quimicosIncluidos: Boolean(c.quimicos_incluidos),
            piscina: {
                volumenM3: c.volumen_m3,
                revestimiento: c.revestimiento,
                filtro: c.filtro
            }
        })),
        servicios: (resSrv.data || []).map(s => ({
            id: s.id,
            nombre: s.nombre,
            valorNeto: s.valor_neto
        })),
        quimicos: (resQuim.data || []).map(q => ({
            id: q.id,
            nombre: q.nombre,
            unidad: q.unidad,
            costoNeto: Number(q.costo_neto) || 0,
            valorNeto: Number(q.valor_neto) || 0,
            stockActual: Number(q.stock_actual) || 0,
            stockMinimo: Number(q.stock_minimo) || 0
        })),
        agenda: (resAg.data || []).map(a => ({
            id: a.id,
            fecha: a.fecha,
            hora: a.hora,
            clienteId: a.cliente_id,
            servicioId: a.servicio_id,
            valorServicioNeto: a.valor_servicio_neto !== null && a.valor_servicio_neto !== undefined
                ? Number(a.valor_servicio_neto)
                : null,
            cobrarInsumos: a.cobrar_insumos !== null && a.cobrar_insumos !== undefined
                ? Boolean(a.cobrar_insumos)
                : null,
            estado: a.estado,
            estadoPago: a.estado_pago || 'Pendiente',
            metodoPago: a.metodo_pago || '',
            cloro: a.cloro || '',
            cloroTotal: a.cloro_total || '',
            ph: a.ph || '',
            alcalinidad: a.alcalinidad || '',
            carbonatos: a.carbonatos || '',
            notas: a.notas || '',
            insumosUsados: a.insumos_usados || []
        })),
        perfiles: (resPerf.data || []).map(p => ({
            id: p.id,
            nombre: p.nombre,
            email: p.email,
            telefono: p.telefono || '',
            rol: p.rol
        })),
        mensajesClientes: (resMsg.data || []).map(m => ({
            id: m.id,
            clienteId: m.cliente_id,
            mensaje: m.mensaje,
            estado: m.estado || 'Pendiente',
            createdAt: m.created_at
        }))
    };
}

// --- PORTAL DE CLIENTES (ACCESO POR RUT) ---
export async function consultarClientePorRutDB(rutIngresado) {
    const rutBuscado = normalizarRut(rutIngresado);
    if (!rutBuscado) return { ok: false, mensaje: 'Ingresa un RUT válido.' };

    const { data: clientesData, error: errCli } = await supabase.from('clientes').select('*');
    if (errCli) return { ok: false, mensaje: 'Error de conexión al buscar cliente.' };

    const cliente = (clientesData || []).find(c => normalizarRut(c.rut) === rutBuscado);
    if (!cliente) return { ok: false, mensaje: 'No encontramos un cliente registrado con ese RUT.' };

    const [resAg, resSrv, resQuim, resPerf, resMsg] = await Promise.all([
        supabase.from('agenda').select('*').eq('cliente_id', cliente.id).order('fecha', { ascending: false }),
        supabase.from('servicios').select('*'),
        supabase.from('quimicos').select('*'),
        supabase.from('perfiles').select('*').eq('rol', 'admin').limit(1),
        supabase.from('mensajes_clientes').select('*').eq('cliente_id', cliente.id).order('created_at', { ascending: false })
    ]);

    const serviciosMap = {};
    (resSrv.data || []).forEach(s => { serviciosMap[s.id] = s.nombre; });

    const quimicosMap = {};
    (resQuim.data || []).forEach(q => {
        quimicosMap[q.id] = {
            nombre: q.nombre,
            unidad: q.unidad || 'unidad'
        };
    });

    const admin = (resPerf.data && resPerf.data[0]) || null;

    return {
        ok: true,
        cliente: {
            id: cliente.id,
            nombre: cliente.nombre,
            rut: cliente.rut,
            direccion: cliente.direccion,
            telefono: cliente.telefono,
            diaMantencion: cliente.dia_mantencion || '',
            quimicosIncluidos: Boolean(cliente.quimicos_incluidos),
            volumenM3: cliente.volumen_m3,
            revestimiento: cliente.revestimiento,
            filtro: cliente.filtro
        },
        contactoAdmin: {
            nombre: admin ? admin.nombre : 'AquaGestión',
            telefono: admin ? (admin.telefono || '') : ''
        },
        visitas: (resAg.data || []).map(v => {
            const insumosIncluidos = v.cobrar_insumos !== null && v.cobrar_insumos !== undefined
                ? !Boolean(v.cobrar_insumos)
                : Boolean(cliente.quimicos_incluidos);

            const insumosDetallados = (v.insumos_usados || []).map(u => {
                const infoQuim = quimicosMap[u.quimicoId];
                return {
                    quimicoId: u.quimicoId,
                    nombre: infoQuim ? infoQuim.nombre : 'Insumo',
                    cantidad: Number(u.cantidad) || 0,
                    unidad: infoQuim ? infoQuim.unidad : 'unidad'
                };
            });

            return {
                id: v.id,
                fecha: v.fecha,
                hora: v.hora,
                servicio: serviciosMap[v.servicio_id] || 'Mantención de Piscina',
                estado: v.estado,
                estadoPago: v.estado_pago || 'Pendiente',
                metodoPago: v.metodo_pago || '',
                cloro: v.cloro || '-',
                cloroTotal: v.cloro_total || '-',
                ph: v.ph || '-',
                alcalinidad: v.alcalinidad || '-',
                carbonatos: v.carbonatos || '-',
                notas: v.notas || '',
                insumosIncluidos,
                insumosDetallados
            };
        }),
        mensajes: (resMsg.data || []).map(m => ({
            id: m.id,
            mensaje: m.mensaje,
            estado: m.estado || 'Pendiente',
            fecha: m.created_at ? m.created_at.slice(0, 10) : ''
        }))
    };
}

export async function enviarMensajePortalClienteDB(rutIngresado, textoMensaje) {
    const rutBuscado = normalizarRut(rutIngresado);
    const { data: clientesData } = await supabase.from('clientes').select('id, rut');
    const cliente = (clientesData || []).find(c => normalizarRut(c.rut) === rutBuscado);
    if (!cliente) return { ok: false, mensaje: 'Cliente no encontrado.' };

    const { error } = await supabase.from('mensajes_clientes').insert([{
        cliente_id: cliente.id,
        mensaje: textoMensaje.trim(),
        estado: 'Pendiente'
    }]);

    if (error) return { ok: false, mensaje: error.message };
    return { ok: true };
}

export async function marcarMensajeAtendidoDB(id) {
    await supabase.from('mensajes_clientes').update({ estado: 'Atendido' }).eq('id', id);
}

export async function eliminarMensajeClienteDB(id) {
    await supabase.from('mensajes_clientes').delete().eq('id', id);
}

// --- CLIENTES ---
export async function crearClienteDB(cliente) {
    await supabase.from('clientes').insert([{
        nombre: cliente.nombre,
        rut: cliente.rut,
        tipo_documento: cliente.tipoDocumento,
        telefono: cliente.telefono,
        direccion: cliente.direccion,
        dia_mantencion: cliente.diaMantencion || null,
        valor_mantencion_neto: Number(cliente.valorMantencionNeto) || 0,
        quimicos_incluidos: Boolean(cliente.quimicosIncluidos),
        volumen_m3: cliente.piscina.volumenM3,
        revestimiento: cliente.piscina.revestimiento,
        filtro: cliente.piscina.filtro
    }]);
}

export async function actualizarClienteDB(id, cliente) {
    await supabase.from('clientes').update({
        nombre: cliente.nombre,
        rut: cliente.rut,
        tipo_documento: cliente.tipoDocumento,
        telefono: cliente.telefono,
        direccion: cliente.direccion,
        dia_mantencion: cliente.diaMantencion || null,
        valor_mantencion_neto: Number(cliente.valorMantencionNeto) || 0,
        quimicos_incluidos: Boolean(cliente.quimicosIncluidos),
        volumen_m3: cliente.piscina.volumenM3,
        revestimiento: cliente.piscina.revestimiento,
        filtro: cliente.piscina.filtro
    }).eq('id', id);
}

export async function eliminarClienteDB(id) {
    await supabase.from('clientes').delete().eq('id', id);
}

// --- SERVICIOS ---
export async function crearServicioDB(srv) {
    await supabase.from('servicios').insert([{
        nombre: srv.nombre,
        valor_neto: srv.valorNeto
    }]);
}

export async function actualizarServicioDB(id, srv) {
    await supabase.from('servicios').update({
        nombre: srv.nombre,
        valor_neto: srv.valorNeto
    }).eq('id', id);
}

export async function eliminarServicioDB(id) {
    await supabase.from('servicios').delete().eq('id', id);
}

// --- QUÍMICOS E INVENTARIO ---
export async function crearQuimicoDB(quim) {
    await supabase.from('quimicos').insert([{
        nombre: quim.nombre,
        unidad: quim.unidad,
        costo_neto: Number(quim.costoNeto) || 0,
        valor_neto: Number(quim.valorNeto) || 0,
        stock_actual: Number(quim.stockActual) || 0,
        stock_minimo: Number(quim.stockMinimo) || 0
    }]);
}

export async function actualizarQuimicoDB(id, quim) {
    await supabase.from('quimicos').update({
        nombre: quim.nombre,
        unidad: quim.unidad,
        costo_neto: Number(quim.costoNeto) || 0,
        valor_neto: Number(quim.valorNeto) || 0,
        stock_actual: Number(quim.stockActual) || 0,
        stock_minimo: Number(quim.stockMinimo) || 0
    }).eq('id', id);
}

export async function actualizarStockQuimicoDB(id, nuevoStock) {
    const stockSeguro = Math.max(0, Number(nuevoStock) || 0);
    await supabase.from('quimicos').update({
        stock_actual: stockSeguro
    }).eq('id', id);
}

export async function eliminarQuimicoDB(id) {
    await supabase.from('quimicos').delete().eq('id', id);
}

// --- AGENDA Y VISITAS ---
export async function crearAgendaDB(item) {
    await supabase.from('agenda').insert([{
        fecha: item.fecha,
        hora: item.hora,
        cliente_id: item.clienteId,
        servicio_id: item.servicioId,
        estado: 'Pendiente',
        estado_pago: 'Pendiente'
    }]);
}

export async function completarVisitaDB(id, reporte) {
    await supabase.from('agenda').update({
        estado: 'Completado',
        valor_servicio_neto: Number(reporte.valorServicioNeto) || 0,
        cobrar_insumos: Boolean(reporte.cobrarInsumos),
        cloro: reporte.cloro,
        cloro_total: reporte.cloroTotal,
        ph: reporte.ph,
        alcalinidad: reporte.alcalinidad,
        carbonatos: reporte.carbonatos,
        notas: reporte.notas,
        insumos_usados: reporte.insumosUsados,
        estado_pago: reporte.estadoPago || 'Pendiente',
        metodo_pago: reporte.estadoPago === 'Pagado' ? (reporte.metodoPago || 'Transferencia') : ''
    }).eq('id', id);
}

export async function actualizarPagoVisitaDB(id, estadoPago, metodoPago = '') {
    await supabase.from('agenda').update({
        estado_pago: estadoPago,
        metodo_pago: estadoPago === 'Pagado' ? metodoPago : ''
    }).eq('id', id);
}

export async function eliminarAgendaDB(id) {
    await supabase.from('agenda').delete().eq('id', id);
}

// --- GESTIÓN DE USUARIOS (SOLO ADMIN) ---
export async function crearUsuarioDB({ nombre, email, telefono, password, rol }) {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ action: 'create', nombre, email, telefono, password, rol })
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'Error al crear usuario');
    return result;
}

export async function actualizarPerfilDB(id, { nombre, telefono, rol }) {
    await supabase.from('perfiles').update({ nombre, telefono, rol }).eq('id', id);
}

export async function eliminarUsuarioDB(userId) {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ action: 'delete', userId })
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'Error al eliminar usuario');
    return result;
}