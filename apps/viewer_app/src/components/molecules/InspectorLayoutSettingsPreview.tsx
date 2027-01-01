import type { LayoutSnapshot } from '../../features/inspector-layout/types';
const items = [
  {
    id: 1,
    x: 67,
    numberPath:
      'M88.4893 53.9091V67H87.294V55.1619H87.2173L84.1491 57.201V55.9609L87.2429 53.9091H88.4893Z',
  },
  {
    id: 2,
    x: 99,
    numberPath:
      'M114.964 67V66.1243L119.241 61.3175C119.799 60.6868 120.248 60.1477 120.589 59.7003C120.93 59.2528 121.177 58.8395 121.331 58.4602C121.488 58.081 121.567 57.6868 121.567 57.2777C121.567 56.7791 121.45 56.3445 121.216 55.9737C120.986 55.5987 120.668 55.3068 120.263 55.098C119.858 54.8892 119.402 54.7848 118.895 54.7848C118.358 54.7848 117.888 54.8999 117.483 55.13C117.082 55.3601 116.771 55.6754 116.549 56.076C116.328 56.4766 116.217 56.9368 116.217 57.4567H115.073C115.073 56.7322 115.239 56.0909 115.571 55.5327C115.908 54.9702 116.366 54.5291 116.946 54.2095C117.53 53.8899 118.19 53.7301 118.927 53.7301C119.656 53.7301 120.304 53.8878 120.87 54.2031C121.437 54.5142 121.883 54.9382 122.206 55.4751C122.53 56.0121 122.692 56.6129 122.692 57.2777C122.692 57.7592 122.607 58.2259 122.437 58.6776C122.27 59.1293 121.983 59.6321 121.574 60.1861C121.165 60.7401 120.598 61.4176 119.873 62.2188L116.626 65.843V65.9261H123.101V67H114.964Z',
  },
  {
    id: 3,
    x: 131,
    numberPath:
      'M151.048 67.179C150.243 67.179 149.522 67.0341 148.887 66.7443C148.252 66.4503 147.75 66.0433 147.379 65.5234C147.008 65.0036 146.812 64.4048 146.791 63.7273H147.999C148.02 64.2045 148.167 64.6222 148.44 64.9801C148.713 65.3338 149.075 65.6108 149.527 65.8111C149.978 66.0071 150.481 66.1051 151.035 66.1051C151.64 66.1051 152.173 65.9922 152.633 65.7663C153.098 65.5405 153.46 65.2315 153.72 64.8395C153.984 64.4432 154.116 63.9957 154.116 63.4972C154.116 62.9687 153.982 62.5021 153.713 62.0973C153.445 61.6925 153.059 61.3771 152.556 61.1513C152.058 60.9254 151.461 60.8125 150.767 60.8125H150V59.7386H150.767C151.333 59.7386 151.834 59.6364 152.269 59.4318C152.708 59.223 153.053 58.9311 153.304 58.5561C153.556 58.1811 153.681 57.7401 153.681 57.233C153.681 56.7514 153.573 56.3274 153.355 55.9609C153.138 55.5945 152.831 55.3068 152.435 55.098C152.043 54.8892 151.585 54.7848 151.061 54.7848C150.554 54.7848 150.089 54.8828 149.667 55.0788C149.245 55.2749 148.904 55.5518 148.645 55.9098C148.389 56.2678 148.252 56.6918 148.235 57.1818H147.078C147.096 56.5 147.283 55.9013 147.641 55.3857C148.003 54.8658 148.483 54.4609 149.079 54.1712C149.68 53.8771 150.345 53.7301C151.074 53.7301C151.845 53.7301 152.512 53.8878 153.074 54.2031C153.637 54.5185 154.071 54.9382 154.378 55.4624C154.689 55.9822 154.845 56.5554 154.845 57.1818C154.845 57.9276 154.642 58.5668 154.238 59.0994C153.833 59.6278 153.287 59.9943 152.601 60.1989V60.282C153.436 60.4482 154.093 60.8189 154.57 61.3942C155.051 61.9652 155.292 62.6662 155.292 63.4972C155.292 64.196 155.109 64.8246 154.743 65.3828C154.376 65.9368 153.873 66.3757 153.234 66.6996C152.599 67.0192 151.87 67.179 151.048 67.179Z',
  },
];
export function InspectorLayoutSettingsPreview({
  settings,
  active,
}: {
  settings: NonNullable<LayoutSnapshot['settings']>;
  active: string;
}) {
  return (
    <div className="design-layout-settings-preview-shell" data-active-preview={active}>
      <div className="design-layout-settings-preview design-layout-settings-preview--placeholder">
        Preview
      </div>
      <div
        className={`design-layout-settings-preview design-layout-settings-preview--strokes${settings.strokes === 'INCLUDED' ? ' is-active' : ''}`}
        aria-label="Strokes preview"
      >
        <svg width="240" height="120" fill="none" aria-hidden="true">
          <g className="design-layout-settings-strokes-left">
            <rect x="43" y="37" width="48" height="48" rx="2" fill="#444444"></rect>
            <rect x="49" y="43" width="36" height="36" rx="2" fill="#2c2c2c"></rect>
          </g>
          <g className="design-layout-settings-strokes-right">
            <rect x="98" y="37" width="99" height="48" rx="2" fill="#444444"></rect>
            <rect x="104" y="43" width="87" height="36" rx="2" fill="#2c2c2c"></rect>
          </g>
          <rect
            className="design-layout-settings-strokes-outline"
            x="48.5"
            y="42.5"
            width="143"
            height="37"
            rx="1.5"
            stroke="rgba(255,255,255,0.4)"
            strokeDasharray="4 2"
            vectorEffect="non-scaling-stroke"
          ></rect>
        </svg>
      </div>
      <div className="design-layout-settings-preview" aria-label="Canvas stacking preview">
        <svg width="240" height="120" fill="none" aria-hidden="true">
          {(settings.stacking === 'FIRST_ON_TOP' ? [...items].reverse() : items).map((item) => (
            <g
              key={item.id}
              data-stacking-item={item.id}
              filter="url(#reverse-stacking-order-filter)"
            >
              <rect x={item.x} y="40" width="40" height="40" rx="20" fill="#2c2c2c" />
              <path fill="#ffffff" d={item.numberPath} />
              <rect x={item.x - 0.5} y="39.5" width="41" height="41" rx="20.5" stroke="#ffffff" />
            </g>
          ))}
          <rect
            x="58.5"
            y="28.5"
            width="123"
            height="63"
            rx="3.5"
            stroke="rgba(255,255,255,0.4)"
            strokeDasharray="4 2"
          ></rect>
          <defs>
            <filter
              id="reverse-stacking-order-filter"
              x="-1px"
              y="-1px"
              width="44"
              height="42"
              filterUnits="objectBoundingBox"
              colorInterpolationFilters="sRGB"
            >
              <feFlood floodOpacity="0" result="BackgroundImageFix"></feFlood>
              <feColorMatrix
                in="SourceAlpha"
                type="matrix"
                values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0"
                result="hardAlpha"
              ></feColorMatrix>
              <feOffset dx="2"></feOffset>
              <feComposite in2="hardAlpha" operator="out"></feComposite>
              <feColorMatrix
                type="matrix"
                values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.25 0"
              ></feColorMatrix>
              <feBlend
                mode="normal"
                in2="BackgroundImageFix"
                result="effect1_dropShadow_1112_23748"
              ></feBlend>
              <feBlend
                mode="normal"
                in="SourceGraphic"
                in2="effect1_dropShadow_1112_23748"
                result="shape"
              ></feBlend>
            </filter>
          </defs>
        </svg>
      </div>
      <div
        className={`design-layout-settings-preview design-layout-settings-preview--baseline${settings.baseline ? ' is-active' : ''}`}
        aria-label="Align text baseline preview"
      >
        <svg width="240" height="120" fill="none" aria-hidden="true">
          <path
            className="design-layout-settings-baseline-line"
            d="M38 60.5h164"
            stroke="#96207a"
          ></path>
          <g className="design-layout-settings-baseline-a">
            <path
              fill="#ffffff"
              d="M63.8516 67L65.2514 63.0561H70.7486L72.1484 67H73.4013L68.6392 53.9091H67.3608L62.5987 67H63.8516ZM65.6349 61.9822L67.9553 55.4624H68.0447L70.3651 61.9822H65.6349Z"
            ></path>
            <rect x="46.5" y="38.5" width="43" height="43" rx="1.5" stroke="#ffffff"></rect>
          </g>
          <rect
            className="design-layout-settings-baseline-empty"
            x="98.5"
            y="38.5"
            width="43"
            height="43"
            rx="1.5"
            stroke="#ffffff"
          ></rect>
          <g className="design-layout-settings-baseline-g">
            <path
              fill="#ffffff"
              d="M171.843 68.8864C174.169 68.8864 175.895 67.7486 175.895 65.2557V55.1818H174.783V57.0547H174.668C174.265 56.1726 173.453 55.0476 171.651 55.0476C169.222 55.0476 167.592 57.0803 167.592 60.0653C167.592 63.076 169.279 64.8977 171.632 64.8977C173.396 64.8977 174.259 63.875 174.649 62.9737H174.751V65.1854C174.751 67.0135 173.581 67.8636 171.843 67.8636C170.161 67.8636 169.356 67.0518 168.941 66.304L168.007 66.9176C168.583 68.0426 169.835 68.8864 171.843 68.8864ZM171.766 63.8558C169.816 63.8558 168.736 62.2962 168.736 60.0462C168.736 57.8345 169.797 56.0831 171.766 56.0831C173.69 56.0831 174.77 57.745 174.77 60.0462C174.77 62.4176 173.658 63.8558 171.766 63.8558Z"
            ></path>
            <rect x="150.5" y="38.5" width="43" height="43" rx="1.5" stroke="#ffffff"></rect>
          </g>
          <rect
            className="design-layout-settings-baseline-outline"
            x="38.5"
            y="30.5"
            width="163"
            height="59"
            rx="3.5"
            stroke="rgba(255,255,255,0.4)"
            strokeDasharray="4 2"
            vectorEffect="non-scaling-stroke"
          ></rect>
        </svg>
      </div>
    </div>
  );
}
