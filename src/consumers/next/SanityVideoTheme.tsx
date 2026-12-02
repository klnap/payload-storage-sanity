import Player from 'next-video/player'
import Sutro from 'player.style/sutro/react'
import { type ComponentProps, createContext, type ReactNode, useContext } from 'react'

type PlayerProps = ComponentProps<typeof Player>
type ThemeProps = ComponentProps<typeof Sutro>

const PosterContext = createContext<{
  poster: ReactNode
  theme?: PlayerProps['theme']
} | null>(null)

function VideoTheme({ children, ...props }: ThemeProps) {
  const { poster, theme: Theme = Sutro } = useContext(PosterContext) ?? { poster: null }
  return (
    <Theme {...props}>
      {poster}
      {children}
    </Theme>
  )
}

export function ThemedVideoPlayer({
  posterSlot,
  theme,
  crossOrigin,
  ...props
}: PlayerProps & Pick<ComponentProps<'video'>, 'preload'> & { posterSlot?: ReactNode }) {
  // next-video 2.8.3 clones elements with Children.toArray() both when identifying
  // its poster child and when filtering it out. Inject it into the theme once,
  // so it does not also become fallback content inside the media element.
  return (
    <PosterContext.Provider value={{ poster: posterSlot, theme }}>
      {/* The direct Sanity CDN file does not require CORS for native playback. */}
      <Player {...props} theme={VideoTheme} crossOrigin={crossOrigin} />
    </PosterContext.Provider>
  )
}
