import { SkeletonBar, SkeletonDot, SkeletonRows, SkeletonTools } from '../shell/Skeleton'
import './AnalysisBrowse.css'

/** Cars per class section in the car pane, so the sections differ in length. */
const CLASS_ROWS = [3, 4, 2] as const

/**
 * The browse list (Setups, Analysis) while it loads: the tool row with `chips` filters, then the
 * two panes in placeholder shapes, classes of cars on the left and the picked car's groups of rows
 * on the right. Sits directly in the page, where the real `.browse` would.
 */
export function BrowseSkeleton({ chips }: { chips: number }) {
  return (
    <>
      <SkeletonTools chips={chips} />
      <div className="browse skeleton-browse" aria-hidden="true">
        <div className="card list-card browse-cars">
          {CLASS_ROWS.map((count, section) => (
            <div key={section} className="skeleton-browse-section">
              <div className="skeleton-browse-head">
                <SkeletonBar width="28px" />
                <SkeletonBar width="40%" />
              </div>
              <SkeletonRows count={count} mark offset={section * 3} />
            </div>
          ))}
        </div>
        <div className="browse-detail">
          <div className="skeleton-browse-title">
            <SkeletonDot size="large" />
            <SkeletonBar width="220px" size="title" />
            <SkeletonBar width="160px" />
          </div>
          {[4, 3].map((count, group) => (
            <div key={group} className="skeleton-browse-section">
              <div className="skeleton-browse-head">
                <SkeletonBar width="18%" />
              </div>
              <SkeletonRows count={count} columns={1} offset={group * 4} />
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
