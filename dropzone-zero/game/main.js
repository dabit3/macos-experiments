import './styles.css'
import { asset } from './assets.js'
import { loadArena } from './arena.js'
import { loadEffects, SHIELDS, Sound, WEAPONS } from './effects.js'
import { Game } from './game.js'
import { STORM_HOLD, STORM_SHRINK } from './rules.js'

const el = id => document.getElementById(id)
const title = el('title'), deploy = el('deploy'), result = el('result'), hud = el('hud')
const clock = seconds => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`
const digits = n => String(n).padStart(2, '0')
const swap = (node, text) => { if (node.textContent !== text) node.textContent = text }
title.style.setProperty('--arena-art', `url("${asset('style/style_key.png')}")`)

function drawRadarBase(plan, size) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#151927'
  ctx.fillRect(0, 0, size, size)
  const cellSize = size / plan.side
  const palette = { storm: '#302743', perimeter: '#4b4863', dropzone: '#645437',
    container: '#4a6574', barricade: '#647c8b', vantage: '#595276' }
  for (const cell of plan.cells) {
    const color = palette[cell.elevationMeters ? 'vantage' : cell.id]
    if (color) {
      ctx.fillStyle = color
      ctx.fillRect(cell.col * cellSize, cell.row * cellSize, cellSize, cellSize)
    }
  }
  ctx.strokeStyle = '#25283c'
  ctx.beginPath()
  for (let i = 1; i < 8; i++) {
    const a = i * size / 8
    ctx.moveTo(a, 0)
    ctx.lineTo(a, size)
    ctx.moveTo(0, a)
    ctx.lineTo(size, a)
  }
  ctx.stroke()
  return canvas
}

function makeUI(plan) {
  const radar = el('radar'), size = radar.width, ctx = radar.getContext('2d')
  const ground = drawRadarBase(plan, size), scale = size / plan.size
  const abs = v => (v + plan.size / 2) * scale
  const hitmarker = el('hitmarker'), shade = el('shade'), notice = el('notice')
  const slots = [...document.querySelectorAll('.slot')]
  const zone = el('zone'), zoneLabel = el('zone-label'), zoneTime = el('zone-time')
  const hostiles = el('hostiles'), health = el('health'), shield = el('shield'),
    healthBar = el('health-bar'), shieldBar = el('shield-bar'), weapon = el('weapon-name'),
    ammo = el('ammo'), reserve = el('reserve'), reload = el('reload-state'),
    charges = el('cover-charges'), recharge = el('recharge')
  let noticeTimer
  const color = { trooper: '#fb8a79', breacher: '#ffb064', sniper: '#dc9cff' }
  return {
    live() {
      title.hidden = result.hidden = true
      hud.hidden = false
      notice.classList.remove('on')
      hitmarker.classList.remove('on')
      shade.style.opacity = 0
    },
    notice(message) {
      notice.textContent = message
      notice.classList.add('on')
      clearTimeout(noticeTimer)
      noticeTimer = setTimeout(() => notice.classList.remove('on'), 1400)
    },
    feedback(hit, damage) {
      hitmarker.classList.toggle('on', hit)
      shade.style.opacity = damage.toFixed(2)
    },
    update(game) {
      const { player, time, radius, enemies, covers, loadout, index } = game
      const load = loadout[index], active = WEAPONS[index]
      const outside = Math.hypot(player.x, player.z) > radius
      zone.classList.toggle('danger', outside)
      swap(zoneLabel, outside ? 'OUTSIDE SAFE ZONE' : time < STORM_HOLD ? 'STORM IN' :
        time < STORM_HOLD + STORM_SHRINK ? 'STORM CLOSING' : 'FINAL RING')
      swap(zoneTime, clock(Math.ceil((time < STORM_HOLD ? STORM_HOLD : STORM_HOLD + STORM_SHRINK) - time)))
      swap(hostiles, digits(enemies.filter(e => e.hp > 0).length))
      swap(health, String(Math.ceil(player.health)))
      swap(shield, String(Math.ceil(player.shield)))
      healthBar.style.width = `${player.health}%`
      shieldBar.style.width = `${player.shield / SHIELDS * 100}%`
      swap(weapon, active.name.toUpperCase())
      swap(ammo, digits(load.ammo))
      swap(reserve, `/ ${digits(load.reserve)}`)
      swap(reload, game.reload > 0 ? 'RELOADING' : 'R RELOAD')
      swap(charges, digits(game.charges))
      swap(recharge, game.charges < 2 ? `${Math.ceil(game.recharge)}s` : '')
      slots.forEach((slot, i) => {
        slot.classList.toggle('selected', i === index)
        slot.setAttribute('aria-current', i === index ? 'true' : 'false')
      })
      ctx.drawImage(ground, 0, 0)
      ctx.strokeStyle = '#bb83fa'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(size / 2, size / 2, radius * scale, 0, 2 * Math.PI)
      ctx.stroke()
      for (const cover of covers) {
        ctx.fillStyle = '#76e3f3'
        ctx.fillRect(abs(cover.x - cover.w / 2), abs(cover.z - cover.d / 2), Math.max(2, cover.w * scale), Math.max(2, cover.d * scale))
      }
      for (const enemy of enemies) {
        if (enemy.hp <= 0) continue
        ctx.fillStyle = color[enemy.kind]
        ctx.beginPath()
        ctx.arc(abs(enemy.x), abs(enemy.z), enemy.kind === 'breacher' ? 3 : 2.3, 0, 2 * Math.PI)
        ctx.fill()
      }
      ctx.save()
      ctx.translate(abs(player.x), abs(player.z))
      ctx.rotate(-player.yaw)
      ctx.fillStyle = '#aaf2ff'
      ctx.beginPath()
      ctx.moveTo(0, -6)
      ctx.lineTo(4.7, 4)
      ctx.lineTo(0, 2.8)
      ctx.lineTo(-4.7, 4)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    },
    result(state, stats) {
      hud.hidden = true
      result.hidden = false
      result.dataset.state = state
      const won = state === 'victory'
      el('result-heading').textContent = won ? 'VICTORY' : 'DEFEAT'
      el('result-detail').textContent = won ? 'All hostiles eliminated. Dropzone secure.' : 'Your signal was lost. Deploy again to reclaim the arena.'
      const accuracy = stats.shots > 0 ? `${Math.round(100 * stats.hits / stats.shots)}%` : '—'
      el('result-stats').replaceChildren(...[
        ['SURVIVED', clock(stats.time)], ['ELIMINATED', digits(stats.eliminated)], ['ACCURACY', accuracy], ['COVER USED', digits(stats.deployments)],
      ].map(([name, value]) => {
        const item = document.createElement('div')
        const label = document.createElement('small')
        label.textContent = name
        const score = document.createElement('strong')
        score.textContent = value
        item.append(label, score)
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
  const [arena, effects] = await Promise.all([loadArena(), loadEffects()])
  const game = new Game(el('arena'), arena, effects, sound, makeUI(arena.plan))
  deploy.addEventListener('click', () => game.start())
  el('replay').addEventListener('click', () => game.start())
  deploy.disabled = false
  el('load-status').textContent = 'SYSTEM READY · BROWSER WEBGL'
} catch (error) {
  el('load-status').textContent = 'ARENA OFFLINE · WEBGL 2 AND GAME ASSETS ARE REQUIRED'
  console.error('Dropzone Zero could not initialize', error)
}
