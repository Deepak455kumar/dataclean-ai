import { writeFile } from 'node:fs/promises'
import { syntheticOrders } from '../src/engine/demo.js'

await writeFile(new URL('../samples/performance-10000.csv', import.meta.url), syntheticOrders(10_000), 'utf8')
