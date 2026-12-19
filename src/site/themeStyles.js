import { palettes } from '../palette/colors'
import { getRoles, serializeRoles } from '../palette/roles'

export const paletteModes = Object.fromEntries(palettes.map(({ id, mode }) => [id, mode]))

export const themeCss = palettes
  .map(({ id }) =>
    serializeRoles(getRoles(id), 'css').replace(':root', ':root[data-palette="' + id + '"]')
  )
  .join('')
