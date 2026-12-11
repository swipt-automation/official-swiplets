# Charging Monitor

Real-time charging power, adapter protocol, and battery health telemetry for iOS using `device.battery()` from `@swipt/api/ios/device` (introduced in [swipt-automation/swipt#33](https://github.com/swipt-automation/swipt/pull/33)).

## Features

- Live input power, net battery power, system load, conversion loss, and session peak tracking with a live SwiftUI power chart
- Negotiated wired USB-C PD (`UsbHvcMenu`) and wireless (Qi2 / MagSafe) adapter profiles
- Battery voltage, instantaneous/average current, cycle count, health percentage, capacity breakdown, thermal/slow-charging indicators, and real-time rate-based charging time estimates
- Shortcuts-exposed `read` action for one-shot telemetry queries and `watch` streaming action for live monitoring
