#!/usr/bin/env node

import fs from 'node:fs/promises'
import { extname, join } from 'node:path'
import { spawn }  from 'node:child_process'
import { availableParallelism } from 'node:os'

const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.avi', '.mov', '.webm'])

async function collectVideos(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const videos = []

  for (const entry of entries) {
    const fullPath = join(dir, entry.name)

    if (entry.isDirectory()) {
      const nested = await collectVideos(fullPath)
      videos.push(...nested)
    } else if (VIDEO_EXTS.has(extname(entry.name).toLowerCase())) {
      videos.push(fullPath)
    }
  }

  return videos
}

function getDuration(file) {
    return new Promise((resolve, reject) => {
        const ffprobe = spawn('ffprobe', [
            '-v', 'error',
            '-show_entries', 'format=duration',
            '-of', 'default=noprint_wrappers=1:nokey=1',
            file,
        ])

        let output = ''

        ffprobe.stdout.on('data', (chunk) => {
            output += chunk.toString()
        })

        ffprobe.on('error', reject)

        ffprobe.on('close', (code) => {
            if (code !== 0 ) {
                reject(new Error(`ffprobe exited with code ${code} for ${file}`))
            } else {
                const duration = parseFloat(output.trim())
                if (Number.isNaN(duration)) {
                    reject(new Error(`No duration found for ${file}`))
                } else {
                    resolve(duration)
                }
            }
        })
    })
}

async function safeDuration(video) {
  try {
    return await getDuration(video)
  } catch (err) {
    console.warn(`Skipping ${video}: ${err.message}`)
    return 0
  }
}

async function getTotalDuration(videos, concurrency = 6) {
  let next = 0
  let total = 0
  let done = 0

  async function worker() {
    while (next < videos.length) {
      const video = videos[next]
      next++
      const duration = await safeDuration(video)
      total += duration
      done++
      process.stdout.write(`\rProcessed ${done}/${videos.length}`)
    }
  }

  const workerCount = Math.min(concurrency, videos.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  console.log()

  return total
}


const root = process.argv[2] ?? process.cwd()

const videos = await collectVideos(root)
console.log(`Found ${videos.length} videos`)

console.time('processing time')
const totalSeconds = await getTotalDuration(videos, availableParallelism())
console.timeEnd('processing time')

const hours = Math.floor(totalSeconds / 3600)
const minutes = Math.floor((totalSeconds % 3600) / 60)
const seconds = Math.floor(totalSeconds % 60)

console.log(`Total: ${hours}h ${minutes}m ${seconds}s`)