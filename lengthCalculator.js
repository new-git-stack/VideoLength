#!/usr/bin/env node

import fs from 'node:fs/promises'
import { extname, join } from 'node:path'
import { spawn }  from 'node:child_process'
import { availableParallelism } from 'node:os'
import { stdout } from 'node:process'

const VIDEO_EXTS = new Set([
  '.mp4', '.m4v', '.mkv', '.avi', '.mov', '.webm',
  '.flv', '.wmv', '.mpg', '.mpeg', '.3gp', '.ogv',
  '.mts', '.m2ts', '.vob',
])

async function collectVideos(dir) {
    let entries

    try {
        entries = await fs.readdir(dir, { withFileTypes: true })
    } catch (err) {
        console.warn(`Cannot read ${dir}: ${err.message}`)
        return []
    }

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
        let errorOutput = ''

        ffprobe.stdout.on('data', (chunk) => {
            output += chunk.toString()
        })

        ffprobe.stderr.on('data', (chunk) => {
            errorOutput += chunk.toString()
        })

        ffprobe.on('error', reject)

        ffprobe.on('close', (code) => {
            if (code !== 0 ) {
                reject(new Error(`ffprobe exited with code ${code}: ${errorOutput.trim()}`))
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
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
        return await getDuration(video)
    } catch (err) {
        if (attempt == 2) {
            console.warn(`Skipping ${video}: ${err.message}`)
            return null
        }
    }
  }
}

async function getTotalDuration(videos, concurrency = 6) {
  let next = 0
  let total = 0
  let done = 0
  let skipped = 0

  async function worker() {
    while (next < videos.length) {
      const video = videos[next]
      next++
      const duration = await safeDuration(video)
      if (duration === null) {
        skipped++
      } else {
        total += duration
      }
      done++
      process.stdout.write(`\rProcessed ${done - skipped}/${videos.length}`)
    }
  }

  const workerCount = Math.min(concurrency, videos.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  console.log()

  return { total, skipped }
}


const root = process.argv[2] ?? process.cwd()

const videos = await collectVideos(root)
console.log(`Found ${videos.length} videos`)

console.time('Processing time')
const { total: totalSeconds, skipped } = await getTotalDuration(videos, availableParallelism())
console.timeEnd('Processing time')

if (skipped > 0) console.log(`Warning: ${skipped} file(s) skipped, total is incomplete`)

const days = Math.floor((totalSeconds / 3600) / 24)
const hours = Math.floor(totalSeconds / 3600) % 24
const minutes = Math.floor((totalSeconds % 3600) / 60)
const seconds = Math.floor(totalSeconds % 60)

if (days) {
    console.log(`Total: ${days}d ${hours}h ${minutes}m ${seconds}s`)
} else if (hours) {
    console.log(`Total: ${hours}h ${minutes}m ${seconds}s`)
} else if (minutes) {
    console.log(`Total: ${minutes}m ${seconds}s`)
} else {
    console.log(`Total: ${seconds}s`)
}