local _, addon = ...

local FRAME_MILLISECONDS = 12
local CALLS_BETWEEN_CHECKS = 20

local slices = {}
local running = nil
local deadline = nil
local calls = 0

addon.slices = slices

function addon.breathe()
  calls = calls + 1
  if deadline == nil or calls < CALLS_BETWEEN_CHECKS then
    return
  end
  calls = 0
  if debugprofilestop() >= deadline then
    coroutine.yield()
  end
end

function slices.start(work, finished, failed, frameMilliseconds)
  local job = { thread = coroutine.create(work) }
  running = job
  local function step()
    if running ~= job then
      return
    end
    deadline = debugprofilestop() + (frameMilliseconds or FRAME_MILLISECONDS)
    local succeeded, result = coroutine.resume(job.thread)
    deadline = nil
    if not succeeded then
      running = nil
      failed(result)
    elseif coroutine.status(job.thread) == "dead" then
      running = nil
      finished(result)
    else
      C_Timer.After(0, step)
    end
  end
  C_Timer.After(0, step)
end
