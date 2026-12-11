import './styles.css'
import { Vector3 } from 'three'
import { asset } from './assets.js'
import { loadArena } from './arena.js'
import { loadEffects, SHIELDS, Sound, WEAPONS } from './effects.js'
import { Game } from './game.js'
import { compassOffset, crosshairGap, STORM_HOLD, STORM_SHRINK } from './rules.js'

const el = id => document.getElementById(id)
const title = el('title'), deploy = el('deploy'), result = el('result'), hud = el('hud')
const clock = seconds => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`
const swap = (node, text) => { if (node.textContent !== text) node.textContent = text }
const radians = Math.PI / 180
const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const clamp = value => Math.max(0, Math.min(1, value))
el('logo').src = asset('processed/logo_dropzone_zero.png')

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const use = document.createElementNS(svg.namespaceURI, 'use')
  use.setAttribute('href', `#i-${name}`)
  svg.setAttribute('aria-hidden', 'true')
  svg.append(use)
  return svg
}

function drawRadarBase(plan, size) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d'), step = size / plan.side
  ctx.fillStyle = '#111a2bd9'
  ctx.fillRect(0, 0, size, size)
  const palette = { storm: '#282237', perimeter: '#697181', dropzone: '#66533b',
    container: '#435e74', barricade: '#6b8492', vantage: '#686080' }
  for (const cell of plan.cells) {
    const color = palette[cell.elevationMeters ? 'vantage' : cell.id]
    if (!color) continue
    ctx.fillStyle = color
    ctx.fillRect(cell.col * step, cell.row * step, step + 0.2, step + 0.2)
  }
  ctx.strokeStyle = '#b2cdec1f'
  for (const r of [0.19, 0.35]) {
    ctx.beginPath()
    ctx.arc(size / 2, size / 2, size * r, 0, 2 * Math.PI)
    ctx.stroke()
  }
  return canvas
}

function makeRadar(plan) {
  const radar = el('radar'), size = radar.width, ctx = radar.getContext('2d')
  const mid = size / 2, scale = size / (plan.size + 29), at = v => mid + v * scale
  const inset = (size - plan.size * scale) / 2
  const ground = drawRadarBase(plan, 320)
  const rim = new Path2D()
  for (let i = 0; i <= 8; i++) {
    const a = (i + 0.5) * Math.PI / 4
    rim[i === 0 ? 'moveTo' : 'lineTo'](mid + Math.cos(a) * (mid - 5), mid + Math.sin(a) * (mid - 5))
  }
  rim.closePath()
  return ({ player, radius, covers, time }, enemies) => {
    ctx.clearRect(0, 0, size, size)
    ctx.save()
    ctx.clip(rim)
    ctx.fillStyle = '#11172bd2'
    ctx.fillRect(0, 0, size, size)
    ctx.drawImage(ground, inset, inset, size - 2 * inset, size - 2 * inset)
    const angle = -player.yaw - Math.PI / 2
    const x = at(player.x), y = at(player.z)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.arc(x, y, 39, angle - 0.48, angle + 0.48)
    ctx.fillStyle = '#8cf4ff40'
    ctx.fill()
    ctx.strokeStyle = '#cf9cffbd'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(mid, mid, radius * scale, 0, 2 * Math.PI)
    ctx.stroke()
    const sweep = ctx.createConicGradient(time * 0.82, mid, mid)
    sweep.addColorStop(0, '#9ee8ff00')
    sweep.addColorStop(0.89, '#9ee8ff00')
    sweep.addColorStop(1, '#9ee8ff4d')
    ctx.fillStyle = sweep
    ctx.fillRect(0, 0, size, size)
    ctx.fillStyle = '#83f2ff'
    for (const c of covers) ctx.fillRect(at(c.x - c.w / 2), at(c.z - c.d / 2), Math.max(3, c.w * scale), Math.max(3, c.d * scale))
    ctx.fillStyle = '#ff6477'
    for (const e of enemies) {
      ctx.beginPath()
      ctx.arc(at(e.x), at(e.z), 2.7, 0, 2 * Math.PI)
      ctx.fill()
    }
    ctx.translate(x, y)
    ctx.rotate(-player.yaw)
    ctx.fillStyle = '#aaf2ff'
    ctx.beginPath()
    ctx.moveTo(0, -7)
    ctx.lineTo(5, 5)
    ctx.lineTo(0, 2.9)
    ctx.lineTo(-5, 5)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
    ctx.globalAlpha = 0.75
    ctx.strokeStyle = '#a9bfdc'
    ctx.lineWidth = 1.5
    ctx.stroke(rim)
    ctx.globalAlpha = 1
  }
}

function makeCompass() {
  const canvas = el('compass'), ctx = canvas.getContext('2d')
  const { width, height } = canvas, middle = width / 2, scale = 4.8
  return (player, enemies) => {
    ctx.clearRect(0, 0, width, height)
    const bearing = -player.yaw / radians
    ctx.textAlign = 'center'
    ctx.shadowColor = '#050915'
    ctx.shadowBlur = 5
    const first = Math.floor((bearing - middle / scale) / 5)
    for (let step = first; step <= first + width / scale / 5 + 1; step++) {
      const x = middle + (step * 5 - bearing) * scale
      const cardinal = step % 9 === 0
      ctx.globalAlpha = clamp((middle - Math.abs(x - middle)) / 103)
      ctx.fillStyle = cardinal ? '#f3fbff' : '#bccde0'
      ctx.fillRect(x, 31, cardinal ? 2 : 1.4, cardinal ? 11 : step % 3 === 0 ? 8 : 4)
      if (cardinal) {
        ctx.font = 'bold 23px Arial'
        ctx.fillText(directions[((step / 9) % 8 + 8) % 8], x, 26)
      } else if (step % 3 === 0) {
        ctx.font = 'bold 12px Arial'
        ctx.fillText(String((step * 5 % 360 + 360) % 360), x, 24)
      }
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = '#ff667e'
    for (const e of enemies) {
      const x = middle + compassOffset(Math.atan2(e.x - player.x, player.z - e.z) / radians, bearing) * scale
      ctx.globalAlpha = clamp((middle - Math.abs(x - middle)) / 65)
      ctx.beginPath()
      ctx.moveTo(x, 58); ctx.lineTo(x - 4, 54); ctx.lineTo(x, 50); ctx.lineTo(x + 4, 54)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = '#ffe0a0'
    ctx.beginPath()
    ctx.moveTo(middle, 44); ctx.lineTo(middle - 5, 36); ctx.lineTo(middle + 5, 36)
    ctx.fill()
  }
}

function makeUI(plan) {
  const drawRadar = makeRadar(plan), drawCompass = makeCompass()
  const hitmarker = el('hitmarker'), shade = el('shade'), arrow = el('damage-direction'), notice = el('notice')
  const world = el('world-feedback'), killfeed = el('killfeed'), crosshair = el('crosshair')
  const slots = [...document.querySelectorAll('.slot')]
  const cells = [...document.querySelectorAll('#shield i')]
  const projected = new Vector3(), forward = new Vector3(), relative = new Vector3()
  let noticeTimer, popups = []
  const active = game => game.enemies.filter(e => e.hp > 0)
  return {
    live() {
      title.hidden = result.hidden = true
      hud.hidden = false
      popups = []
      world.replaceChildren()
      killfeed.replaceChildren()
      notice.classList.remove('on')
      hitmarker.classList.remove('on')
      shade.style.opacity = arrow.style.opacity = 0
    },
    notice(message) {
      swap(notice, message)
      notice.classList.add('on')
      clearTimeout(noticeTimer)
      noticeTimer = setTimeout(() => notice.classList.remove('on'), 1200)
    },
    pop(position, text, eliminated = false) {
      const node = document.createElement('div')
      node.className = `world-damage${eliminated ? ' elimination' : ''}`
      node.textContent = text
      world.append(node)
      popups.push({ position: position.clone(), node, start: performance.now() })
    },
    kill(kind, name) {
      const row = document.createElement('div'), weapon = document.createElement('b')
      row.className = 'feed-entry'
      weapon.textContent = name.toUpperCase()
      row.append('YOU ', weapon, ` ${kind.toUpperCase()}`)
      killfeed.prepend(row)
      setTimeout(() => row.remove(), 3000)
    },
    frame(game) {
      const { camera, player, ads, hitAge, killAge, damageAge, damageBearing, recoil, flashAge } = game
      drawCompass(player, active(game))
      crosshair.style.setProperty('--gap', `${crosshairGap(player.walking, recoil, flashAge, ads, game.sprinting)}px`)
      hitmarker.classList.toggle('on', hitAge < 0.17 || killAge < 0.28)
      hitmarker.classList.toggle('elimination', killAge < 0.28)
      const damage = Math.max(0, 1 - damageAge / 0.46)
      shade.style.opacity = damage
      arrow.style.opacity = damageBearing === null ? 0 : damage
      if (damageBearing !== null) arrow.style.setProperty('--direction', `${damageBearing + player.yaw}rad`)
      const now = performance.now()
      camera.getWorldDirection(forward)
      popups = popups.filter(({ position, node, start }) => {
        const age = (now - start) / 900
        if (age >= 1) { node.remove(); return false }
        projected.copy(position)
        projected.y += 0.55 * age
        const inFront = relative.copy(projected).sub(camera.position).dot(forward) > 0
        projected.project(camera)
        node.hidden = !inFront || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1
        node.style.left = `${(projected.x + 1) * 50}%`
        node.style.top = `${(1 - projected.y) * 50}%`
        node.style.opacity = Math.min(1, (1 - age) * 2.4)
        return true
      })
    },
    update(game) {
      const { player, time, radius, loadout, index } = game
      const load = loadout[index], enemies = active(game)
      const outside = Math.hypot(player.x, player.z) > radius
      el('zone').classList.toggle('danger', outside)
      swap(el('zone-time'), clock(Math.ceil((time < STORM_HOLD ? STORM_HOLD : STORM_HOLD + STORM_SHRINK) - time)))
      swap(el('hostiles'), String(enemies.length))
      swap(el('health'), String(Math.ceil(player.health)))
      el('shield').setAttribute('aria-valuenow', String(Math.ceil(player.shield)))
      cells.forEach((cell, i) => { cell.style.transform = `scaleX(${clamp(player.shield / SHIELDS * 4 - i)})` })
      el('health-bar').style.transform = `scaleX(${player.health / 100})`
      swap(el('weapon-name'), WEAPONS[index].name)
      swap(el('ammo'), String(load.ammo))
      swap(el('reserve'), `/ ${load.reserve}`)
      el('reload-state').hidden = !(game.reload > 0)
      swap(el('cover-charges'), String(game.charges))
      el('cover').style.setProperty('--charge', `${game.charges === 2 ? 100 : (1 - game.recharge / game.coverRecharge) * 100}%`)
      slots.forEach((slot, i) => {
        slot.classList.toggle('selected', i === index)
        slot.setAttribute('aria-current', String(i === index))
      })
      drawRadar(game, enemies)
    },
    result(state, stats) {
      hud.hidden = true
      result.hidden = false
      result.dataset.state = state
      swap(el('result-heading'), state === 'victory' ? 'VICTORY' : 'ELIMINATED')
      const accuracy = stats.shots ? `${Math.round(100 * stats.hits / stats.shots)}%` : '—'
      el('result-stats').replaceChildren(...[
        ['skull', 'Eliminations', stats.eliminated], ['target', 'Accuracy', accuracy], ['time', 'Time', clock(stats.time)],
      ].map(([glyph, label, value]) => {
        const item = document.createElement('div'), number = document.createElement('b'), caption = document.createElement('small')
        number.textContent = value
        caption.textContent = label
        item.append(icon(glyph), number, caption)
        return item
      }))
      el('replay').focus()
    },
  }
}

const sound = new Sound()
document.addEventListener('pointerdown', () => sound.unlock(), { once: true })
document.addEventListener('keydown', () => sound.unlock(), { once: true })

try {
  const [arena, effects] = await Promise.all([loadArena(), loadEffects(), el('logo').decode()])
  const game = new Game(el('arena'), arena, effects, sound, makeUI(arena.plan))
  for (const button of [deploy, el('replay')]) {
    button.addEventListener('pointerenter', () => sound.cue('hover'))
    button.addEventListener('click', () => game.start())
  }
  deploy.disabled = false
} catch (error) {
  el('load-status').textContent = 'Could not load the arena. WebGL 2 is required.'
  console.error('Dropzone Zero could not initialize', error)
}
