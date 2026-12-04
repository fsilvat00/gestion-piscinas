import { supabase } from './supabaseClient.js';

function verificarError(error, contexto) {
    if (error) {
        alert(`Error en ${contexto}: ${error.message}`);
        throw error;
    }
}

export async function obtenerDB() {
    const [resClientes, resServicios, resQuimicos, resAgenda] = await Promise.all([
        supabase.from('clientes').select('*').order('created_at', { ascending: false }),
        supabase.from('servicios').select('*').order('created_at', { ascending: true }),
        supabase.from('quimicos').select('*').order('created_at', { ascending: true }),
        supabase.from('agenda').select('*').order('fecha', { ascending: true })
    ]);

    return {
        clientes: (resClientes.data || []).map(c => ({
            id: c.id,
            nombre: c.nombre,
            rut: c.rut,
            tipoDocumento: c.tipo_documento,
            telefono: c.telefono,
            direccion: c.direccion,
            piscina: { volumenM3: c.volumen_m3, revestimiento: c.revestimiento, filtro: c.filtro }
        })),
        servicios: (resServicios.data || []).map(s => ({
            id: s.id,
            nombre: s.nombre,
            valorNeto: s.valor_neto
        })),
        quimicos: (resQuimicos.data || []).map(q => ({
            id: q.id,
            nombre: q.nombre,
            unidad: q.unidad,
            valorNeto: q.valor_neto
        })),
        agenda: (resAgenda.data || []).map(a => ({
            id: a.id,
            fecha: a.fecha,
            hora: a.hora,
            clienteId: a.cliente_id,
            servicioId: a.servicio_id,
            estado: a.estado,
            cloro: a.cloro,
            ph: a.ph,
            insumosUsados: a.insumos_usados || [],
            notas: a.notas
        }))
    };
}

export async function crearClienteDB(c) {
    const { error } = await supabase.from('clientes').insert([{
        nombre: c.nombre,
        rut: c.rut,
        tipo_documento: c.tipoDocumento,
        telefono: c.telefono,
        direccion: c.direccion,
        volumen_m3: c.piscina.volumenM3,
        revestimiento: c.piscina.revestimiento,
        filtro: c.piscina.filtro
    }]);
    verificarError(error, 'Guardar Cliente');
}

export async function crearServicioDB(s) {
    const { error } = await supabase.from('servicios').insert([{
        nombre: s.nombre,
        valor_neto: s.valorNeto
    }]);
    verificarError(error, 'Guardar Servicio');
}

export async function crearQuimicoDB(q) {
    const { error } = await supabase.from('quimicos').insert([{
        nombre: q.nombre,
        unidad: q.unidad,
        valor_neto: q.valorNeto
    }]);
    verificarError(error, 'Guardar Químico');
}

export async function crearAgendaDB(a) {
    const { error } = await supabase.from('agenda').insert([{
        fecha: a.fecha,
        hora: a.hora,
        cliente_id: a.clienteId,
        servicio_id: a.servicioId,
        estado: 'Programado'
    }]);
    verificarError(error, 'Agendar Visita');
}

export async function completarVisitaDB(id, datos) {
    const { error } = await supabase.from('agenda').update({
        estado: 'Completado',
        cloro: datos.cloro,
        ph: datos.ph,
        insumos_usados: datos.insumosUsados,
        notas: datos.notas
    }).eq('id', id);
    verificarError(error, 'Completar Visita');
}