import type { City } from './types'
import { hanoi } from './vietnam/hanoi'
import { hoChiMinh } from './vietnam/ho-chi-minh'
import { daNang } from './vietnam/da-nang'
import { hoiAn } from './vietnam/hoi-an'
import { nhaTrang } from './vietnam/nha-trang'
import { phuQuoc } from './vietnam/phu-quoc'
import { daLat } from './vietnam/da-lat'

export const vietnam: City[] = [hanoi, hoChiMinh, daNang, hoiAn, nhaTrang, phuQuoc, daLat]
