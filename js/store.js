import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabaseClient.js';

function limpiarRut(rut) {
    return (rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
}

export async function obtenerDB() {
    const [resClientes, resServicios, resQuimicos, resAgenda, resPerfiles, resMensajes] = await Promise.all([
        supabase.from('clientes').select('*').order('created_at', { ascending: true }),
        supabase.from('servicios').select('*').order('created_at', { ascending: true }),
        supabase.from('quimicos').select('*').order('created_at', { ascending: true }),
        supabase.from('agenda').select('*').order('fecha', { ascending: true }).order('hora', { ascending: true }),
        supabase.from('perfiles').select('*').order('created_at', { ascending: true }),
        supabase.from('mensajes_clientes').select('*').order('created_at', { ascending: false })
    ]);

    return {
        clientes: (resClientes.data || []).map(c => ({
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
                volumenM3: Number(c.volumen_m3) || 0,
                revestimiento: c.revestimiento || 'Fibra de Vidrio',
                filtro: c.filtro || 'Arena'
            }
        })),
        servicios: (resServicios.data || []).map(s => ({
            id: s.id,
            nombre: s.nombre,
            valorNeto: Number(s.valor_neto) || 0
        })),
        quimicos: (resQuimicos.data || []).map(q => ({
            id: q.id,
            nombre: q.nombre,
            unidad: q.unidad,
            costoNeto: Number(q.costo_neto) || 0,
            valorNeto: Number(q.valor_neto) || 0,
            stockActual: Number(q.stock_actual) || 0,
            stockMinimo: Number(q.stock_minimo) || 0
        })),
        agenda: (resAgenda.data || []).map(a => ({
            id: a.id,
            fecha: a.fecha,
            hora: a.hora,
            clienteId: a.cliente_id,
            servicioId: a.servicio_id,
            tecnicoId: a.tecnico_id || '',
            estado: a.estado || 'Pendiente',
            valorServicioNeto: a.valor_servicio_neto !== null && a.valor_servicio_neto !== undefined ? Number(a.valor_servicio_neto) : null,
            cobrarInsumos: a.cobrar_insumos !== null && a.cobrar_insumos !== undefined ? Boolean(a.cobrar_insumos) : null,
            cloro: a.cloro || '',
            cloroTotal: a.cloro_total || '',
            ph: a.ph || '',
            alcalinidad: a.alcalinidad || '',
            carbonatos: a.carbonatos || '',
            notas: a.notas || '',
            insumosUsados: Array.isArray(a.insumos_usados) ? a.insumos_usados : [],
            estadoPago: a.estado_pago || 'Pendiente',
            metodoPago: a.metodo_pago || ''
        })),
        perfiles: (resPerfiles.data || []).map(p => ({
            id: p.id,
            nombre: p.nombre,
            email: p.email,
            telefono: p.telefono || '',
            rol: p.rol || 'tecnico'
        })),
        mensajesClientes: (resMensajes.data || []).map(m => ({
            id: m.id,
            clienteId: m.cliente_id,
            rut: m.rut || '',
            mensaje: m.mensaje || '',
            estado: m.estado || 'Pendiente',
            fecha: m.created_at ? m.created_at.slice(0, 10) : ''
        }))
    };
}

export async function crearClienteDB(datos) {
    await supabase.from('clientes').insert([{
        nombre: datos.nombre,
        rut: datos.rut,
        tipo_documento: datos.tipoDocumento,
        telefono: datos.telefono,
        direccion: datos.direccion,
        dia_mantencion: datos.diaMantencion || '',
        valor_mantencion_neto: Number(datos.valorMantencionNeto) || 0,
        quimicos_incluidos: Boolean(datos.quimicosIncluidos),
        volumen_m3: datos.piscina.volumenM3,
        revestimiento: datos.piscina.revestimiento,
        filtro: datos.piscina.filtro
    }]);
}

export async function actualizarClienteDB(id, datos) {
    await supabase.from('clientes').update({
        nombre: datos.nombre,
        rut: datos.rut,
        tipo_documento: datos.tipoDocumento,
        telefono: datos.telefono,
        direccion: datos.direccion,
        dia_mantencion: datos.diaMantencion || '',
        valor_mantencion_neto: Number(datos.valorMantencionNeto) || 0,
        quimicos_incluidos: Boolean(datos.quimicosIncluidos),
        volumen_m3: datos.piscina.volumenM3,
        revestimiento: datos.piscina.revestimiento,
        filtro: datos.piscina.filtro
    }).eq('id', id);
}

export async function eliminarClienteDB(id) {
    await supabase.from('clientes').delete().eq('id', id);
}

export async function crearServicioDB(datos) {
    await supabase.from('servicios').insert([{
        nombre: datos.nombre,
        valor_neto: datos.valorNeto
    }]);
}

export async function actualizarServicioDB(id, datos) {
    await supabase.from('servicios').update({
        nombre: datos.nombre,
        valor_neto: datos.valorNeto
    }).eq('id', id);
}

export async function eliminarServicioDB(id) {
    await supabase.from('servicios').delete().eq('id', id);
}

export async function crearQuimicoDB(datos) {
    await supabase.from('quimicos').insert([{
        nombre: datos.nombre,
        unidad: datos.unidad,
        costo_neto: Number(datos.costoNeto) || 0,
        valor_neto: Number(datos.valorNeto) || 0,
        stock_actual: Number(datos.stockActual) || 0,
        stock_minimo: Number(datos.stockMinimo) || 0
    }]);
}

export async function actualizarQuimicoDB(id, datos) {
    await supabase.from('quimicos').update({
        nombre: datos.nombre,
        unidad: datos.unidad,
        costo_neto: Number(datos.costoNeto) || 0,
        valor_neto: Number(datos.valorNeto) || 0,
        stock_actual: Number(datos.stockActual) || 0,
        stock_minimo: Number(datos.stockMinimo) || 0
    }).eq('id', id);
}

export async function actualizarStockQuimicoDB(id, nuevoStock) {
    await supabase.from('quimicos').update({
        stock_actual: Math.max(0, Number(nuevoStock) || 0)
    }).eq('id', id);
}

export async function eliminarQuimicoDB(id) {
    await supabase.from('quimicos').delete().eq('id', id);
}

export async function crearAgendaDB(datos) {
    await supabase.from('agenda').insert([{
        fecha: datos.fecha,
        hora: datos.hora,
        cliente_id: datos.clienteId,
        servicio_id: datos.servicioId,
        tecnico_id: datos.tecnicoId || null,
        estado: 'Pendiente',
        estado_pago: 'Pendiente'
    }]);
}

export async function asignarTecnicoAgendaDB(id, tecnicoId) {
    await supabase.from('agenda').update({
        tecnico_id: tecnicoId || null
    }).eq('id', id);
}

export async function actualizarHoraAgendaDB(id, nuevaHora) {
    await supabase.from('agenda').update({
        hora: nuevaHora
    }).eq('id', id);
}

export async function completarVisitaDB(id, datos) {
    await supabase.from('agenda').update({
        estado: 'Completado',
        valor_servicio_neto: Number(datos.valorServicioNeto) || 0,
        cobrar_insumos: Boolean(datos.cobrarInsumos),
        cloro: datos.cloro,
        cloro_total: datos.cloroTotal,
        ph: datos.ph,
        alcalinidad: datos.alcalinidad,
        carbonatos: datos.carbonatos,
        notas: datos.notas,
        insumos_usados: datos.insumosUsados,
        estado_pago: datos.estadoPago,
        metodo_pago: datos.metodoPago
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

export async function crearUsuarioDB({ nombre, email, telefono, password, rol }) {
    const clienteTemp = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data, error } = await clienteTemp.auth.signUp({ email, password });
    if (error) throw error;
    if (data && data.user) {
        await supabase.from('perfiles').upsert([{
            id: data.user.id,
            nombre,
            email,
            telefono,
            rol
        }]);
    }
}

export async function actualizarPerfilDB(id, datos) {
    await supabase.from('perfiles').update({
        nombre: datos.nombre,
        telefono: datos.telefono,
        rol: datos.rol
    }).eq('id', id);
}

export async function eliminarUsuarioDB(id) {
    await supabase.from('perfiles').delete().eq('id', id);
}

export async function consultarClientePorRutDB(rutInput) {
    const rutBuscado = limpiarRut(rutInput);
    if (rutBuscado.length < 7) {
        return { ok: false, mensaje: 'Ingresa un RUT válido.' };
    }

    const { data: clientes, error: errCli } = await supabase.from('clientes').select('*');
    if (errCli) return { ok: false, mensaje: 'Error de conexión: ' + errCli.message };

    const cliente = (clientes || []).find(c => limpiarRut(c.rut) === rutBuscado);
    if (!cliente) {
        return { ok: false, mensaje: 'No encontramos una ficha asociada a ese RUT.' };
    }

    const [resAgenda, resServicios, resQuimicos, resAdmins, resMensajes] = await Promise.all([
        supabase.from('agenda').select('*').eq('cliente_id', cliente.id).order('fecha', { ascending: false }),
        supabase.from('servicios').select('*'),
        supabase.from('quimicos').select('*'),
        supabase.from('perfiles').select('nombre, telefono, email').eq('rol', 'admin').limit(1),
        supabase.from('mensajes_clientes').select('*').eq('cliente_id', cliente.id).order('created_at', { ascending: false })
    ]);

    const mapaServicios = {};
    (resServicios.data || []).forEach(s => { mapaServicios[s.id] = s.nombre; });

    const mapaQuimicos = {};
    (resQuimicos.data || []).forEach(q => {
        mapaQuimicos[q.id] = { nombre: q.nombre, unidad: q.unidad };
    });

    const visitas = (resAgenda.data || []).map(v => {
        const insumosUsados = Array.isArray(v.insumos_usados) ? v.insumos_usados : [];
        const insumosDetallados = insumosUsados.map(u => {
            const infoQ = mapaQuimicos[u.quimicoId] || {};
            return {
                quimicoId: u.quimicoId,
                nombre: u.nombre || infoQ.nombre || 'Insumo',
                cantidad: u.cantidad,
                unidad: u.unidad || infoQ.unidad || 'unidad'
            };
        });

        return {
            id: v.id,
            fecha: v.fecha,
            hora: v.hora,
            servicio: mapaServicios[v.servicio_id] || 'Mantención de Piscina',
            estado: v.estado || 'Pendiente',
            estadoPago: v.estado_pago || 'Pendiente',
            metodoPago: v.metodo_pago || '',
            cloro: v.cloro || '',
            cloroTotal: v.cloro_total || '',
            ph: v.ph || '',
            alcalinidad: v.alcalinidad || '',
            carbonatos: v.carbonatos || '',
            notas: v.notas || '',
            insumosUsados,
            insumosDetallados,
            insumosIncluidos: v.cobrar_insumos !== null && v.cobrar_insumos !== undefined
                ? !Boolean(v.cobrar_insumos)
                : Boolean(cliente.quimicos_incluidos)
        };
    });

    const mensajes = (resMensajes.data || []).map(m => ({
        id: m.id,
        mensaje: m.mensaje,
        estado: m.estado || 'Pendiente',
        fecha: m.created_at ? m.created_at.slice(0, 10) : ''
    }));

    const admin = (resAdmins.data && resAdmins.data[0]) || { nombre: 'AquaGestión', telefono: '', email: '' };

    return {
        ok: true,
        cliente: {
            id: cliente.id,
            nombre: cliente.nombre,
            rut: cliente.rut,
            direccion: cliente.direccion,
            telefono: cliente.telefono,
            volumenM3: cliente.volumen_m3,
            revestimiento: cliente.revestimiento,
            filtro: cliente.filtro
        },
        visitas,
        mensajes,
        contactoAdmin: admin
    };
}

export async function enviarMensajePortalClienteDB(rutInput, textoMensaje) {
    const rutBuscado = limpiarRut(rutInput);
    const { data: clientes } = await supabase.from('clientes').select('id, rut');
    const cliente = (clientes || []).find(c => limpiarRut(c.rut) === rutBuscado);
    if (!cliente) return { ok: false, mensaje: 'Cliente no encontrado.' };

    const { error } = await supabase.from('mensajes_clientes').insert([{
        cliente_id: cliente.id,
        rut: cliente.rut,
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