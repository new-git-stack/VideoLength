#!/usr/bin/env node

import fs from 'node:fs/promises'
import { extname, join } from 'node:path'
import { spawn }  from 'node:child_process'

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


const root = process.argv[2] ?? process.cwd()

const videos = await collectVideos(root)
console.log(`Found ${videos.length} videos`)

const BATCH_SIZE = 6
let totalSeconds = 0

console.time('duration')
for (let i = 0; i < videos.length; i += BATCH_SIZE) {
  const batch = videos.slice(i, i + BATCH_SIZE)
  const durations = await Promise.all(batch.map(safeDuration))
  totalSeconds += durations.reduce((sum, d) => sum + d, 0)
}
console.timeEnd('duration')

const hours = Math.floor(totalSeconds / 3600)
const minutes = Math.floor((totalSeconds % 3600) / 60)
const seconds = Math.floor(totalSeconds % 60)

console.log(`Total: ${hours}h ${minutes}m ${seconds}s`)