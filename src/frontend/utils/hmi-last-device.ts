// IOloom: the HMI designer keeps the device that the user chose last, for each screen and after a
// restart. A class designs all its screens for one panel, for example the 7" panel of 800 x 480,
// so the designer must not open each screen again on the small browser device.
import { DEFAULT_HMI_DEVICE, HMI_DEVICE_PRESETS } from '../../middleware/shared/utils/hmi/device-presets'

const KEY = 'ioloom-hmi-device'

/** The device preset that the user chose last, or the default device. */
export function lastHmiDevice(): string {
  try {
    const id = localStorage.getItem(KEY)
    return id && HMI_DEVICE_PRESETS.some((d) => d.id === id) ? id : DEFAULT_HMI_DEVICE
  } catch {
    return DEFAULT_HMI_DEVICE
  }
}

/** Keeps a device preset as the one that the designer opens next. */
export function rememberHmiDevice(id: string): void {
  try {
    if (HMI_DEVICE_PRESETS.some((d) => d.id === id)) localStorage.setItem(KEY, id)
  } catch {
    // With no storage, the designer keeps the device for this session only.
  }
}
