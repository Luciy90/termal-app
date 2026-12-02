import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {families, listMaterials, referenceValueAt, type CatalogCard} from '@termal/catalog'
import {Calculator} from './calculator'
import './style.css'

const catalog = listMaterials()
const format = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 5})
const filters = [
  ['all', 'Все'], ['upper-limits', 'Нормативные точки'], ['table', 'Таблица λ'], ['manual', 'Ручной ввод'],
] as const

function MaterialDetails({card}: {card: CatalogCard}) {
  const [input, setInput] = useState('')
  const [selected, setSelected] = useState('')
  const model = card.conductivity
  let output = ''
  if (input.trim() && model.kind !== 'manual') {
    const meanC = /^[-+]?\d+(?:[.,]\d+)?$/.test(input.trim()) ? Number(input.trim().replace(',', '.')) : NaN
    if (!Number.isFinite(meanC)) output = 'Введите температуру числом.'
    else if (model.kind === 'upper-limits' && !selected) output = 'Выберите нормативную точку.'
    else {
      try {
        const result = referenceValueAt(card.id, model.kind === 'table'
          ? {kind: 'temperature', meanC}
          : {kind: 'select-upper-limit', nominalC: Number(selected), meanC})
        const prefix = result.valueType === 'upper-limit' ? 'Нормативный потолок λ ≤ ' : 'λ = '
        output = prefix + format.format(result.lambdaWmK) + ' Вт/(м·К)'
      } catch (error) {
        if (!(error instanceof RangeError)) throw error
        output = 'Температура вне области выбранных данных. Требуется ручное значение для этих условий.'
      }
    }
  }

  return <div className="details">
    <p className="source">{card.source}</p>
    {card.maxServiceC !== undefined && <p>Применение {card.minServiceC !== undefined && 'от ' + card.minServiceC + ' ' }до {card.maxServiceC} °C</p>}
    {card.maxDensityKgM3 && <p>Плотность ≤ {card.maxDensityKgM3} кг/м³</p>}
    {card.densityRangeKgM3 && <p>Плотность {card.densityRangeKgM3.join('–')} кг/м³</p>}
    {card.note && <p>{card.note}</p>}
    {model.kind === 'manual' && <p>Для расчёта понадобится λ конкретного изделия при ожидаемой средней температуре слоя.</p>}
    {model.kind === 'upper-limits' && <fieldset>
      <legend>Нормативная точка</legend>
      {model.points.map(point => <label className="choice" key={point.nominalC}>
        <input type="radio" name={card.id} value={point.nominalC} checked={selected === String(point.nominalC)}
          onChange={event => setSelected(event.target.value)}/>
        <span>{point.nominalC} ± {point.toleranceC} °C · λ ≤ {format.format(point.maxLambdaWmK)} Вт/(м·К)</span>
      </label>)}
    </fieldset>}
    {model.kind === 'table' && <table><thead><tr><th>t, °C</th><th>λ, Вт/(м·К)</th></tr></thead>
      <tbody>{model.points.map(point => <tr key={point.temperatureC}><td>{point.temperatureC}</td>
        <td>{format.format(point.lambdaWmK)}</td></tr>)}</tbody></table>}
    {model.kind !== 'manual' && <label className="temperature">Средняя температура слоя, °C
      <input inputMode="decimal" value={input} onChange={event => setInput(event.target.value)}/>
    </label>}
    <output aria-live="polite">{output}</output>
  </div>
}

function Materials({onSelect, onCancel}: {onSelect?: (id: string) => void; onCancel?: () => void}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const search = query.trim().toLocaleLowerCase('ru')
  const visible = catalog.filter(card => (filter === 'all' || filter === card.conductivity.kind)
    && (card.name + ' ' + families[card.family]).toLocaleLowerCase('ru').includes(search))
  return <section>
    <h1>{onSelect ? 'Выбор материала слоя' : 'Материалы'}</h1>
    {onCancel && <button onClick={onCancel}>Вернуться к слою</button>}
    <label className="search">Поиск по марке или семейству
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Например, МКРП-340"/>
    </label>
    <nav aria-label="Способ задания теплопроводности">{filters.map(([id, label]) =>
      <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}</nav>
    {visible.map(card => <details key={card.id}><summary>
      <span><strong>{card.name}</strong><small>{families[card.family]}</small></span>
      <span className="mode">{card.conductivity.kind === 'manual' ? 'Вручную' : card.conductivity.kind === 'table' ? 'Таблица λ' : 'Потолок λ'}</span>
    </summary><MaterialDetails card={card}/>
      {onSelect && <button className="primary" onClick={() => onSelect(card.id)}>Выбрать {card.name}</button>}
    </details>)}
    {!visible.length && <section><p>Материалы не найдены.</p><button onClick={() => {setQuery(''); setFilter('all')}}>Сбросить поиск и фильтр</button></section>}
  </section>
}

function App() {
  const [view, setView] = useState<'calculation' | 'materials'>('calculation')
  const [picker, setPicker] = useState<((id: string) => void) | null>(null)
  return <main>
    <header>Расчёт футеровки</header>
    {!picker && <nav aria-label="Разделы приложения">
      <button aria-pressed={view === 'calculation'} onClick={() => setView('calculation')}>Расчёт</button>
      <button aria-pressed={view === 'materials'} onClick={() => setView('materials')}>Материалы</button>
    </nav>}
    <div hidden={view !== 'calculation' || !!picker}>
      <Calculator onPick={apply => setPicker(() => apply)}/>
    </div>
    <div hidden={view !== 'materials' || !!picker}><Materials/></div>
    {picker && <Materials onCancel={() => setPicker(null)} onSelect={id => {picker(id); setPicker(null)}}/>}
  </main>
}

createRoot(document.getElementById('root')!).render(<App/>)
