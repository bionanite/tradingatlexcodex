import {parentPort,workerData} from 'node:worker_threads'
import {report} from './report.js'
const {manifest,book}=workerData
parentPort.postMessage(report(manifest,Buffer.from(book.buffer,book.byteOffset,book.byteLength)))
