// happy-dom's Web Animations reject `finished` with AbortError when an element
// unmounts mid-animation; motion-v falls back to JS animation without it.
delete (Element.prototype as { animate?: unknown }).animate
