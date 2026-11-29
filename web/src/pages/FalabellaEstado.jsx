import { useEffect, useState } from 'react'
import { get, post } from '../api'

const qcBadge = (qc) => {
  const map = { approved: ['Aprobado', 'tag-ok'], pending: ['En revisión', 'tag'], rejected: ['Rechazado', 'tag'] }
  const [t, c] = map[qc] || [qc || '—', 'tag']
  const style = qc === 'rejected' ? { background: 'var(--bad, #d93025)', color: '#fff' } : undefined
  return <span className={`tag ${c}`} style={style}>{t}</span>
}

export default function FalabellaEstado({ cuenta }) {
  const [prods, setProds] = useState(null) // productos REALES de Falabella (de su API)
  const [mapa, setMapa] = useState({}) // seller_sku -> { producto_id, titulo } (mapeo local, para acciones)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const [diag, setDiag] = useState(null)

  const verDiag = async () => {
    if (!cuenta) return
    setBusy('diag'); setError(null); setDiag(null)
    try { setDiag(await get(`/falabella/diag-ordenes?cuenta=${cuenta.id}`)) }
    catch (e) { setError(e.message) } finally { setBusy('') }
  }
  const verFeeds = async () => {
    if (!cuenta) return
    setBusy('feeds'); setError(null); setDiag(null)
    try { setDiag(await get(`/falabella/diag-feeds?cuenta=${cuenta.id}`)) }
    catch (e) { setError(e.message) } finally { setBusy('') }
  }
  const reprocesar = async () => {
    if (!cuenta) return
    if (!window.confirm('Reprocesar las ventas de Falabella de las últimas 48h (desatasca órdenes que no bajaron el stock). ¿Continuar?')) return
    setBusy('repro'); setError(null); setMsg(null)
    try {
      await post(`/falabella/reprocesar?cuenta=${cuenta.id}`)
      setMsg('Ventas reprocesadas. Revisa el stock en unos segundos (debería bajar lo vendido).')
      setTimeout(cargar, 2000)
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }

  const vincular = async () => {
    if (!cuenta) return
    setBusy('vincular'); setError(null); setMsg(null)
    try {
      const r = await post(`/falabella/vincular?cuenta=${cuenta.id}`)
      setMsg(`${r.vinculados} publicación(es) re-vinculada(s)${r.no_encontrados ? ` · ${r.no_encontrados} sin producto en el hub` : ''}. El stock ya vuelve a sincronizarse.`)
      cargar()
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }

  const cargar = () => {
    if (!cuenta) return
    setError(null)
    // Mapeo local: para vincular acciones (republicar/pausar) y el título del hub.
    get(`/falabella/publicaciones?cuenta=${cuenta.id}`)
      .then((pubs) => {
        const m = {}
        ;(pubs || []).forEach((p) => { m[p.seller_sku] = { producto_id: p.producto_id, titulo: p.titulo } })
        setMapa(m)
      })
      .catch(() => {})
    // Catálogo real en Falabella (su API GetProducts).
    get(`/falabella/productos?cuenta=${cuenta.id}`)
      .then((d) => {
        let pr = d?.SuccessResponse?.Body?.Products?.Product
        pr = Array.isArray(pr) ? pr : pr ? [pr] : []
        setProds(
          pr.map((p) => {
            const bu = Array.isArray(p.BusinessUnits?.BusinessUnit) ? p.BusinessUnits.BusinessUnit[0] : p.BusinessUnits?.BusinessUnit
            // Falabella separa inventario vendible y reservado (vendido, pendiente de despacho).
            // No asumimos el nombre del campo: escaneamos la unidad de negocio y tomamos lo que venga.
            let reservado = null, disponible = null
            if (bu) for (const [k, v] of Object.entries(bu)) {
              // Solo valores simples: Falabella a veces devuelve objetos por sitio ({Site:…}) que
              // romperían el render. Ignoramos cualquier cosa que no sea texto/número.
              if (v == null || typeof v === 'object') continue
              if (/reserv/i.test(k)) reservado = v
              else if (/avail|dispon|sellable|saleable/i.test(k)) disponible = v
            }
            const stock = (bu?.Stock != null && typeof bu.Stock !== 'object') ? bu.Stock : null
            return { sku: p.SellerSku, nombre: p.Name, qc: p.QCStatus, publicado: bu?.IsPublished === '1', stock, disponible, reservado, img: !!p.MainImage }
          })
        )
      })
      .catch((e) => { setError('No se pudieron traer tus productos de Falabella: ' + (e.message || 'error')); setProds([]) })
  }
  useEffect(() => { cargar() }, [cuenta]) // eslint-disable-line react-hooks/exhaustive-deps

  const cambiar = async (producto_id, activo) => {
    setBusy(producto_id); setError(null)
    try { await post('/falabella/estado', { producto_id, cuenta_id: cuenta.id, activo }); setTimeout(cargar, 1800) }
    catch (e) { setError(e.message) } finally { setBusy('') }
  }
  const republicar = async (producto_id) => {
    setBusy(producto_id); setError(null)
    try { await post('/falabella/republicar', { producto_id, cuenta_id: cuenta.id }); setTimeout(cargar, 2500) }
    catch (e) { setError(e.message) } finally { setBusy('') }
  }

  if (!cuenta) return null

  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}><div className="strong">Mis publicaciones en Falabella</div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-sm btn-accent" disabled={busy === 'vincular'} onClick={vincular} title="Re-enlaza las publicaciones de Falabella con tus productos por SKU (repara la sincronización de stock)">{busy === 'vincular' ? 'Vinculando…' : '🔗 Vincular por SKU'}</button>
          <button className="btn btn-sm" disabled={busy === 'repro'} onClick={reprocesar} title="Reprocesa las ventas de Falabella de las últimas 48h y baja el stock de lo vendido">{busy === 'repro' ? 'Reprocesando…' : '♻️ Reprocesar ventas'}</button>
          <button className="btn btn-sm" disabled={busy === 'feeds'} onClick={verFeeds} title="Muestra los feeds de ProductUpdate (stock/precio) y sus errores: por qué Falabella no aplica el stock">{busy === 'feeds' ? '…' : '🧪 Diag. envío stock'}</button>
          <button className="btn btn-sm" disabled={busy === 'diag'} onClick={verDiag} title="Trae las órdenes crudas de Falabella para diagnosticar la sincronización de stock">{busy === 'diag' ? '…' : '🔍 Diag. órdenes'}</button>
          <button className="btn btn-sm" onClick={cargar}>↻ Actualizar</button>
        </div>
      </div>
      {msg && <div className="alert alert-ok">{msg}</div>}
      {diag && (
        <div className="card stack" style={{ gap: 6 }}>
          <b className="sm">Diagnóstico (cópialo y pégaselo a Claude)</b>
          <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 11, maxHeight: 320, overflow: 'auto', background: 'var(--bg)', padding: 8, borderRadius: 6, margin: 0 }}>{(() => { try { return JSON.stringify(diag.detalle_ultimo_update || diag.feeds || diag.items_primera_orden || diag.orders || diag || {}, null, 1).slice(0, 4000) } catch { return '(sin datos)' } })()}</pre>
        </div>
      )}
      {error && <div className="alert alert-bad">{error}</div>}
      {prods == null ? (
        <div className="muted">Cargando…</div>
      ) : prods.length === 0 ? (
        <div className="muted sm">No se encontraron productos en tu cuenta de Falabella. Si recién publicaste, dale a «Actualizar» en unos minutos.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%' }}>
            <thead><tr><th>Producto</th><th>SKU</th><th>Estado (QC)</th><th>Disponible</th><th>Img</th><th>Publicado</th><th></th></tr></thead>
            <tbody>
              {prods.map((p) => {
                const link = mapa[p.sku] // vínculo con el hub (si se publicó desde Ventoki)
                const pid = link?.producto_id
                return (
                  <tr key={p.sku}>
                    <td className="strong">{link?.titulo || p.nombre || '—'}</td>
                    <td className="sm muted">{p.sku}</td>
                    <td>{qcBadge(p.qc)}</td>
                    <td className="sm">
                      <span className="strong">{(p.disponible ?? p.stock) ?? '—'}</span>
                      {p.reservado != null && Number(p.reservado) > 0 && (
                        <div className="muted xs" title="Unidades vendidas pendientes de despacho (no disponibles para venta)">🔒 {p.reservado} reservado{Number(p.reservado) === 1 ? '' : 's'}</div>
                      )}
                    </td>
                    <td className="sm">{p.img ? '✓' : '—'}</td>
                    <td className="sm">{p.publicado ? 'Sí' : 'No'}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {pid ? (
                        <>
                          <button className="btn btn-sm" disabled={busy === pid} onClick={() => republicar(pid)} title="Volver a publicar reusando la categoría/marca guardadas">↻ Republicar</button>{' '}
                          {p.publicado
                            ? <button className="btn btn-sm" disabled={busy === pid} onClick={() => cambiar(pid, false)}>Pausar</button>
                            : <button className="btn btn-sm btn-accent" disabled={busy === pid} onClick={() => cambiar(pid, true)}>Reactivar</button>}
                        </>
                      ) : (
                        <span className="muted xs" title="Publicado fuera de Ventoki — no se puede gestionar desde aquí">No vinculado</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted xs" style={{ margin: 0 }}>«Disponible» = unidades vendibles; «🔒 reservado» = vendidas pendientes de despacho (no se descuentan del disponible dos veces). «En revisión» = Falabella está validando; «Rechazado» = revisa la categoría/atributos y vuelve a publicar. «No vinculado» = lo publicaste fuera de Ventoki.</p>
    </div>
  )
}
