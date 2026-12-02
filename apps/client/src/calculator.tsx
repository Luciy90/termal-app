import {useEffect, useRef, useState} from 'react'
import {listMaterials, referenceValueAt} from '@termal/catalog'
import type {WallInput, WallOutcome, WallResult} from './solve.worker'

const materials = listMaterials()
const number = (s: string) => /^[-+]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(s.trim())
  ? Number(s.trim().replace(',', '.')) : NaN
const format = (value: number, digits = 1) => new Intl.NumberFormat('ru-RU', {maximumFractionDigits: digits}).format(value)

function blank(id: number) {
  return {id, label: '', material: '', thickness: '', lambda: '', mean: '', point: ''}
}
const draftKey = 'termal.calculator.draft.v1'
const initial = {gas: '', ambient: '23', inside: '', outside: '', threshold: '60', speed: '1', height: ''}

type Draft = {
  conditions: typeof initial
  mode: 'manualH' | 'upwardAir'
  confirmed: boolean
  layers: ReturnType<typeof blank>[]
}

function restoreDraft(): Draft {
  const fallback: Draft = {conditions: initial, mode: 'manualH', confirmed: false, layers: [1, 2, 3, 4].map(blank)}
  try {
    const saved: Draft = JSON.parse(localStorage.getItem(draftKey) ?? 'null')
    if (!saved || !Array.isArray(saved.layers) || saved.layers.length === 0) return fallback
    const layers = saved.layers.map(layer => ({
      ...layer,
      material: materials.some(card => card.id === layer.material) ? layer.material : '',
      lambda: layer.material && !materials.some(card => card.id === layer.material) ? '' : layer.lambda,
    }))
    return {...fallback, ...saved, layers}
  } catch {
    return fallback
  }
}

function Profile({result}: {result: WallResult}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [selected, select] = useState(0)
  const [zoom, setZoom] = useState(1)
  const total = result.nodes.at(-1)!.xMm
  useEffect(() => {
    const node = canvas.current!
    const ctx = node.getContext('2d')!
    const width = node.width, height = node.height
    const min = result.outerSurfaceC, span = result.hotSurfaceC - min || 1
    const x = (mm: number) => 34 + mm / total * (width - 58)
    const y = (temp: number) => height - 34 - (temp - min) / span * (height - 58)
    ctx.clearRect(0, 0, width, height)
    for (const [i, layer] of result.layers.entries()) {
      ctx.fillStyle = ['#303d37', '#354352', '#493c35'][i % 3]
      ctx.fillRect(x(layer.startXmm), 16, x(layer.endXmm) - x(layer.startXmm), height - 50)
    }
    ctx.strokeStyle = '#ffbe76'
    ctx.lineWidth = 3
    ctx.beginPath()
    result.nodes.forEach((p,i) => i ? ctx.lineTo(x(p.xMm), y(p.temperatureC)) : ctx.moveTo(x(p.xMm), y(p.temperatureC)))
    ctx.stroke()
    const point = result.nodes[selected]
    ctx.fillStyle = '#fff2de'
    ctx.beginPath()
    ctx.arc(x(point.xMm), y(point.temperatureC), 5, 0, 2 * Math.PI)
    ctx.fill()
    ctx.textAlign = 'left'
    ctx.font = '14px system-ui'
    ctx.fillText(format(result.hotSurfaceC) + ' °C', 34, 20)
    ctx.fillText(format(result.outerSurfaceC) + ' °C', 34, height - 42)
    ctx.fillText('0', 34, height - 10)
    ctx.textAlign = 'right'
    ctx.fillText(format(total, 3) + ' мм', width - 15, height - 10)
  }, [result, selected, total, zoom])
  return <section>
    <h2>Профиль температуры</h2>
    <label className="temperature">Масштаб толщины · {zoom}×
      <input aria-label="Масштаб толщины" type="range" min={1} max={8} value={zoom} onChange={event => setZoom(Number(event.target.value))}/>
    </label>
    <div className="profile-scroll">
      <canvas ref={canvas} width={620 * zoom} height={265} style={{width: zoom * 100 + '%'}}
        aria-label="Температура по толщине стенки" onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect()
          const x = (event.clientX - rect.left) / rect.width * event.currentTarget.width
          const mm = (x - 34) / (event.currentTarget.width - 58) * total
          select(result.nodes.reduce((nearest, point, i, nodes) =>
            Math.abs(point.xMm - mm) < Math.abs(nodes[nearest].xMm - mm) ? i : nearest, 0))
        }}/>
    </div>
    <label className="temperature">Температура в узле
      <select aria-label="Температура в узле" value={selected} onChange={event => select(Number(event.target.value))}>
        {result.nodes.map((p,i) => <option key={i} value={i}>T{i} · {format(p.xMm, 4)} мм · {format(p.temperatureC, 3)} °C</option>)}
      </select>
    </label>
  </section>
}

export function Calculator({onPick}: {onPick: (apply: (id: string) => void) => void}) {
  const [draft] = useState(restoreDraft)
  const [conditions, setConditions] = useState(draft.conditions)
  const [mode, setMode] = useState(draft.mode)
  const [confirmed, setConfirmed] = useState(draft.confirmed)
  const [layers, setLayers] = useState(draft.layers)
  const [storageFailed, setStorageFailed] = useState(false)
  useEffect(() => {
    try {
      localStorage.setItem(draftKey, JSON.stringify({conditions, mode, confirmed, layers}))
      setStorageFailed(false)
    } catch {
      setStorageFailed(true)
    }
  }, [conditions, mode, confirmed, layers])
  const [tab, setTab] = useState('conditions')
  const [result, setResult] = useState<WallResult>()
  const [stale, setStale] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const nextId = useRef(draft.layers.reduce((max, layer) => Math.max(max, layer.id), 0) + 1)
  const revision = useRef(0)
  const active = useRef<Worker | undefined>(undefined)
  const errorField = useRef('')
  useEffect(() => {
    if (error && errorField.current) document.getElementById(errorField.current)?.focus()
  }, [error, tab])
  const values = useRef<(ReturnType<typeof referenceValueAt> & {layerId: string})[]>([])
  function changed() {
    revision.current++
    active.current?.terminate()
    setBusy(false)
    setStale(true)
    setError('')
  }
  useEffect(() => () => active.current?.terminate(), [])
  function setLayer(id: number, payload: Partial<ReturnType<typeof blank>>) {
    changed()
    setLayers(list => list.map(layer => layer.id === id ? {...layer, ...payload} : layer))
  }
  function move(i: number, offset: number) {
    const ordered = [...layers]
    ;[ordered[i], ordered[i+offset]] = [ordered[i+offset], ordered[i]]
    changed()
    setLayers(ordered)
  }
  function example() {
    changed()
    setConditions({...initial, gas: '873,1', inside: '20', outside: '10'})
    setMode('manualH')
    setLayers([['A','100','1'],['B','80','0,2'],['C','20','0,1'],['D','4','40']].map(([label,thickness,lambda]) =>
      ({...blank(nextId.current++), label, thickness, lambda})))
    setTab('conditions')
  }
  function calculate() {
    setError('')
    const used: (ReturnType<typeof referenceValueAt> & {layerId: string})[] = []
    const inputs: WallInput['layers'][number][] = []
    for (const [index, layer] of layers.entries()) {
      const material = materials.find(card => card.id === layer.material)
      let lambda = number(layer.lambda)
      if (material && material.conductivity.kind !== 'manual') {
        try {
          const value = referenceValueAt(material.id, material.conductivity.kind === 'table'
            ? {kind:'temperature', meanC:number(layer.mean)}
            : {kind:'select-upper-limit', meanC:number(layer.mean), nominalC:number(layer.point)})
          used.push({...value, layerId: String(layer.id)})
          lambda = value.lambdaWmK
        } catch {
          errorField.current = 'mean-' + layer.id
          setTab('layers')
          setError(`Слой ${index + 1}. Проверьте среднюю температуру и выбранную точку каталога.`)
          return
        }
      }
      inputs.push({layerId:String(layer.id), label: material?.name ?? (layer.label.trim() || `Слой ${index+1}`),
        thicknessMm:number(layer.thickness), manualLambdaWmK:lambda})
    }
    const common = {revision:revision.current, gasC:number(conditions.gas), ambientC:number(conditions.ambient),
      insideHWm2K:number(conditions.inside), thresholdC:number(conditions.threshold), layers:inputs}
    const input: WallInput = mode === 'manualH' ? {...common, outside:{mode,hWm2K:number(conditions.outside)}} :
      {...common, outside:{mode,speedMps:number(conditions.speed),heightM:number(conditions.height),verticalPlateUpwardFlowConfirmed:confirmed}}
    active.current?.terminate()
    const worker = new Worker(new URL('./solve.worker.ts', import.meta.url), {type:'module'})
    active.current = worker
    setBusy(true)
    worker.onmessage = ({data}: MessageEvent<WallOutcome>) => {
      worker.terminate()
      if (revision.current !== input.revision || active.current !== worker) return
      setBusy(false)
      if (data.ok) {
        setResult(data.result)
        values.current = used
        setStale(false)
        setTab('result')
      } else {
        const layerIndex = data.error.layerId ? inputs.findIndex(i => i.layerId === data.error.layerId) : -1
        const path = data.error.path
        const fields: Record<string, string> = {gasC:'gas', ambientC:'ambient', insideHWm2K:'inside', thresholdC:'threshold',
          'outside.hWm2K':'outside', 'outside.heightM':'height', 'outside.speedMps':'speed', outside:'height'}
        errorField.current = layerIndex < 0 ? fields[path] ?? '' :
          (path.endsWith('manualLambdaWmK') ? 'lambda-' : 'thickness-') + inputs[layerIndex].layerId
        setTab(data.error.path.startsWith('layers') ? 'layers' : 'conditions')
        setError(layerIndex >= 0 ? `Слой ${layerIndex+1}. Проверьте толщину и λ. ${data.error.message}` :
          `${data.error.message} (${data.error.path})`)
      }
    }
    worker.onerror = () => {
      worker.terminate()
      if (active.current !== worker) return
      setBusy(false)
      setError('Расчёт прервался. Повторите попытку.')
    }
    worker.postMessage(input)
  }
  const field = (key: keyof typeof initial, label: string) => <label className="temperature">{label}
    <input id={key} inputMode="decimal" value={conditions[key]} onChange={event => {
      changed(); setConditions({...conditions, [key]:event.target.value})
    }}/>
  </label>
  return <section>
    <h1>Расчёт стенки</h1>
    <nav aria-label="Этапы расчёта">{[['conditions','Условия'],['layers','Слои'],['result','Результат']].map(([id,name]) =>
      <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{name}</button>)}</nav>
    {storageFailed && <p role="status" className="warning">Черновик не удалось сохранить на устройстве.</p>}
    {error && <p role="alert" className="warning">{error}</p>}
    {tab === 'conditions' && <>
      {field('gas','Температура газа, °C')}
      {field('ambient','Температура воздуха, °C')}
      {field('inside','Внутренняя теплоотдача α, Вт/(м²·К)')}
      <label className="temperature">Наружная теплоотдача
        <select aria-label="Наружная теплоотдача" value={mode} onChange={event => {changed(); setMode(event.target.value as typeof mode)}}>
          <option value="manualH">Задать коэффициент</option><option value="upwardAir">По обдуву</option>
        </select>
      </label>
      {mode === 'manualH' ? field('outside','Наружная теплоотдача α, Вт/(м²·К)') : <>
        {field('speed','Скорость воздуха, м/с')}
        {field('height','Высота стенки, м')}
        <label className="choice"><input type="checkbox" checked={confirmed} onChange={event => {changed(); setConfirmed(event.target.checked)}}/>
          Вертикальная стенка, естественная конвекция или поток вдоль стенки снизу вверх
        </label>
      </>}
      {field('threshold','Порог температуры кожуха, °C')}
      <nav><button onClick={() => setTab('layers')}>К слоям</button><button onClick={() => {
        const hasInput = conditions.gas || layers.some(layer => layer.thickness || layer.lambda || layer.material)
        if (!hasInput || window.confirm('Заменить текущий черновик эталоном A?')) example()
      }}>Загрузить эталон A</button></nav>
    </>}
    {tab === 'layers' && <>
      <p>От печи к воздуху</p>
      {layers.map((layer,i) => {
        const material = materials.find(card => card.id === layer.material)
        const model = material?.conductivity
        return <section className="layer" key={layer.id}>
          <h2>Слой {i+1}</h2>
          <label className="temperature">Материал слоя {i+1}
            <select value={layer.material} onChange={event => setLayer(layer.id,{material:event.target.value,lambda:'',point:'',mean:''})}>
              <option value="">Указать вручную</option>
              {materials.map(card => <option key={card.id} value={card.id}>{card.name}</option>)}
            </select>
          </label>
          <button onClick={() => onPick(id => setLayer(layer.id,{material:id,lambda:'',point:'',mean:''}))}>
            Подобрать материал слоя {i+1}
          </button>
          {!material && <label className="temperature">Название<input value={layer.label} onChange={e => setLayer(layer.id,{label:e.target.value})}/></label>}
          <label className="temperature">Толщина слоя {i+1}, мм<input id={'thickness-' + layer.id} inputMode="decimal" value={layer.thickness} onChange={e => setLayer(layer.id,{thickness:e.target.value})}/></label>
          {!model || model.kind === 'manual' ? <label className="temperature">λ, Вт/(м·К)<input id={'lambda-' + layer.id} inputMode="decimal" value={layer.lambda} onChange={e => setLayer(layer.id,{lambda:e.target.value})}/></label> : <>
            {model.kind === 'upper-limits' && <label className="temperature">Нормативная точка
              <select value={layer.point} onChange={e => setLayer(layer.id,{point:e.target.value})}>
                <option value="">Выберите точку</option>
                {model.points.map(p => <option key={p.nominalC} value={p.nominalC}>{p.nominalC}±{p.toleranceC} °C · λ ≤ {format(p.maxLambdaWmK,3)}</option>)}
              </select>
            </label>}
            <label className="temperature">Расчётная средняя температура, °C
              <input id={'mean-' + layer.id} inputMode="decimal" value={layer.mean} onChange={e => setLayer(layer.id,{mean:e.target.value})}/>
            </label>
          </>}
          <nav aria-label={`Порядок слоя ${i+1}`}>
            <button disabled={!i} onClick={() => move(i,-1)}>Выше</button>
            <button disabled={i === layers.length-1} onClick={() => move(i,1)}>Ниже</button>
            <button disabled={layers.length === 1} onClick={() => {changed(); setLayers(layers.filter(l => l.id !== layer.id))}}>Удалить</button>
          </nav>
        </section>
      })}
      <button onClick={() => {changed(); setLayers([...layers, blank(nextId.current++)])}}>Добавить слой</button>
    </>}
    {tab === 'result' && (result ? <>
      {stale && <p className="warning">Предыдущий расчёт. Данные изменились.</p>}
      <dl className="summary">
        <div><dt>Температура кожуха</dt><dd>{format(result.outerSurfaceC)} °C</dd></div>
        <div><dt>Тепловой поток q</dt><dd>{format(result.heatFluxWm2)} Вт/м²</dd></div>
        <div><dt>Сопротивление RΣ</dt><dd>{format(result.rTotalM2KW,6)} м²·К/Вт</dd></div>
      </dl>
      <p className={result.thresholdExceeded ? 'warning' : ''}>{result.thresholdExceeded ? 'Превышен заданный порог' : 'В пределах заданного порога'} · {format(result.thresholdC)} °C</p>
      {values.current.some(v => v.valueType === 'upper-limit') && <p className="warning">В расчёте использованы верхние пределы λ.</p>}
      {values.current.filter(v => v.valueType === 'upper-limit').map(v => {
        const layer = result.layers.find(l => l.layerId === v.layerId)!
        return Math.abs(layer.meanC - v.nominalC) > v.toleranceC && <p className="warning" key={v.layerId}>
          {layer.label}. Средняя температура {format(layer.meanC)} °C вне окна {v.nominalC}±{v.toleranceC} °C. Проверьте выбранное значение λ.
        </p>
      })}
      {'convection' in result && <p>Наружная теплоотдача · {format(result.outsideHWm2K,3)} Вт/(м²·К)</p>}
      <Profile key={result.revision} result={result}/>
      <h2>Температуры по слоям</h2>
      {result.layers.map((layer,i) => <details key={layer.layerId}>
        <summary>{i+1}. {layer.label} · {format(layer.hotC,2)} → {format(layer.coldC,2)} °C</summary>
        <div className="details">{format(layer.thicknessMm,4)} мм · λ {format(layer.manualLambdaWmK,5)} Вт/(м·К) · R {format(layer.resistanceM2KW,8)} м²·К/Вт · ΔT {format(layer.dropK,5)} К</div>
      </details>)}
    </> : <p>Введите условия и свойства слоёв, чтобы получить профиль температур.</p>)}
    <p><button className="primary" disabled={busy} onClick={calculate}>{busy ? 'Рассчитываем…' : 'Рассчитать'}</button></p>
  </section>
}
