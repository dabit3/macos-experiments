import { MeshStandardMaterial, SRGBColorSpace, TextureLoader } from 'three'

const urls = import.meta.glob('../assets/{plan,processed,normals,audio,style}/*.{png,json,wav}', {
  eager: true,
  import: 'default',
  query: '?url',
})

export function asset(path) {
  const url = urls[`../assets/${path}`]
  if (!url) throw new Error(`Missing asset: ${path}`)
  return url
}

export async function assetJson(path) {
  const response = await fetch(asset(path))
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`)
  return response.json()
}

const loader = new TextureLoader()

export async function material(name, options = {}) {
  const { albedo = `processed/${name}.png`, normals = `normals/${name}_normal.png`, ...parameters } = options
  const [map, normalMap] = await Promise.all([loader.loadAsync(asset(albedo)), loader.loadAsync(asset(normals))])
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  normalMap.anisotropy = 4
  return new MeshStandardMaterial({ map, normalMap, roughness: 0.84, ...parameters })
}
