const stock = [
  ['Aster Canvas', 'North', '49.50', 'Completed'],
  ['Juniper Notebook', 'West', '18.00', 'Processing'],
  ['Cedar Lamp', 'West', '82.00', 'Completed'],
  ['Maple Tray', 'South', '27.50', 'Pending'],
  ['Birch Planter', 'North', '34.75', 'Completed'],
  ['Iris Organizer', 'East', '42.99', 'Completed'],
  ['Fern Studio Kit', 'East', '66.25', 'Processing'],
  ['Linden Stand', 'North', '29.00', 'Completed'],
]

export function syntheticOrders(size = 72, extraColumns = 0) {
  const heading = ['Order ID', 'Product', 'Region', 'Order Date', 'Revenue', 'Status']
  const extraHeading = Array.from({ length: extraColumns }, (_, i) => `Attribute ${i + 1}`)
  const records = [[...heading, ...extraHeading]]
  for (let i = 0; i < size; i++) {
    if (i > 0 && i % 9 === 4) { records.push(records.at(-1)); continue }
    const [item, region, revenue, status] = stock[i % stock.length]
    const day = 13 + (i % 16)
    const date = [`2026-11-${day}`, `${day}/11/2026`, `${day}-11-2026`][i % 3]
    const product = i % 4 === 1 ? `${item}  ` : i % 7 === 2 ? item.replace(' ', '  ') : item
    const extras = Array.from({ length: extraColumns }, (_, j) => {
      const key = `item-${i % 7919}-attribute-${j + 1}`
      return `${key}-${'x'.repeat(45 - key.length)}`
    })
    records.push([`ORD-${10001 + i}`, product, i % 6 === 1 ? '' : region, i % 13 === 3 ? '' : date, i % 11 === 3 ? '' : revenue, status, ...extras])
  }
  return records.map((row) => row.map((cell) => `"${cell}"`).join(',')).join('\r\n')
}
