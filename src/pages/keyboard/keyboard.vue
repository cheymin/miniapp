<template>
  <div class="wrapper" :class="[keyboardLayout.compact ? 'keyboard-compact' : '']">
    <!-- 左侧：显示与导航区 -->
    <div class="left-panel" :style="leftPanelStyle" :class="!darkTheme ? 't-light-leftpanel' : ''">
      <!-- 顶部操作栏 -->
      <div class="action-bar" :class="!darkTheme ? 't-light-actionbar' : ''">
        <div class="action-btn cancel" @click="cancelAndReturn">
          <text class="action-btn-text cancel-text">Cancel</text>
        </div>
        <div class="action-bar-spacer">
          <text class="action-count-text" v-if="(content || '').length > 20">{{ (content || '').length }}</text>
        </div>
        <div class="action-btn confirm" @click="confirmAndReturn">
          <text class="action-btn-text confirm-text">Done</text>
        </div>
      </div>

      <!-- 系统键盘模式：此处仅显示等待状态 -->
      <div v-if="useSysKb" class="sys-kb-area">
        <text class="sys-kb-hint">系统键盘输入中...</text>
        <text class="sys-kb-preview">{{ displayContent }}</text>
      </div>

      <!-- 改用 scroller 组件恢复文本滚动能力 -->
      <scroller v-if="!useSysKb" ref="displayScroller" class="display-screen" :class="!darkTheme ? 't-light-displayscreen' : ''" scroll-direction="vertical" :show-scrollbar="displayOverflow ? 'true' : 'false'">
        <div ref="displayInner" class="display-inner" @click="onDisplayTap">
          <div
            v-for="(line, lineIndex) in renderLines"
            :key="'line-' + lineIndex"
            class="display-line"
          >
            <div
              v-for="item in line"
              :key="item.type + '-' + item.pos"
              class="char-box"
              :class="[item.isSelect ? 'bg-select' : '']"
              @click="onCharTap(item)"
            >
              <div v-if="item.type === 'cursor' && cursorVisible" class="cursor-caret"></div>
              <text v-else-if="item.type === 'marker'" class="marker-text">{{ item.char }}</text>
              <text v-else-if="item.type === 'text'" class="char-text" :class="[item.isSelect ? 'text-white' : '', !darkTheme ? 't-light-char-text' : '']">{{ item.char }}</text>
            </div>
          </div>
        </div>
      </scroller>

      <!-- 隐藏测量行：20 个半角 '0'，用于实测每字符真实渲染宽度（设计坐标），动态算换行列数 -->
      <div v-if="!useSysKb" ref="charMeasureLine" class="char-measure-line">00000000000000000000</div>

      <div v-if="!useSysKb" class="nav-toolbar" :class="!darkTheme ? 't-light-navtb' : ''">
        <div class="nav-btn nav-btn-dim" :class="!darkTheme ? 't-light-navbtn-dim' : ''" @click="moveCursor('start')"><text class="nav-icon" :class="!darkTheme ? 't-light-navicon' : ''">|<</text></div>
        <div class="nav-btn nav-btn-dim" :class="!darkTheme ? 't-light-navbtn-dim' : ''" @click="moveCursor('left')"><text class="nav-icon" :class="!darkTheme ? 't-light-navicon' : ''"><</text></div>
        <div class="nav-btn nav-btn-dim" :class="!darkTheme ? 't-light-navbtn-dim' : ''" @click="moveCursor('right')"><text class="nav-icon" :class="!darkTheme ? 't-light-navicon' : ''">></text></div>
        <div class="nav-btn nav-btn-dim" :class="!darkTheme ? 't-light-navbtn-dim' : ''" @click="moveCursor('end')"><text class="nav-icon" :class="!darkTheme ? 't-light-navicon' : ''">>|</text></div>
        <div class="nav-btn" :class="!darkTheme ? 't-light-navbtn' : ''" @click="toggleTheme"><text class="nav-icon" :class="!darkTheme ? 't-light-navicon' : ''">{{ darkTheme ? '亮' : '暗' }}</text></div>
        <div class="nav-btn" :class="[!darkTheme ? 't-light-navbtn' : '', learnConfirm ? 'nav-btn-danger' : '']" @click="onClearLearningTap"><text class="nav-icon" :class="!darkTheme ? 't-light-navicon' : ''">{{ learnConfirm ? '清?' : '学' }}</text></div>
      </div>
    </div>

    <!-- 右侧：键盘区 -->
    <div v-if="!useSysKb" class="keyboard-panel" :class="darkTheme ? 't-dark-panel' : ''" :style="keyboardPanelStyle">
      <div class="top-bar-container" :class="darkTheme ? 't-dark-topbar' : ''">
        <div class="tabs">
          <div 
            v-for="tab in tabs" 
            :key="tab.id"
            class="tab-item" 
            :class="[currentLayout === tab.id ? 'tab-active' : '', darkTheme ? (currentLayout === tab.id ? 't-dark-tab-active' : 't-dark-tab') : '']"
            @click="switchLayout(tab.id)"
          >
            <text class="tab-text" :class="[currentLayout === tab.id ? 'tab-text-active' : '', darkTheme ? (currentLayout === tab.id ? 't-dark-tab-text-active' : 't-dark-tab-text') : '']">{{ tab.name }}</text>
          </div>
        </div>

        <!-- 候选词遮罩 -->
        <div class="candidate-box" :class="darkTheme ? 't-dark-cand' : ''" v-if="displayPinyinBuffer.length > 0 || predictionList.length > 0">
          <div class="pinyin-preview" :class="darkTheme ? 't-dark-cand' : ''" v-if="displayPinyinBuffer.length > 0">
            <text class="pinyin-text" :class="darkTheme ? 't-dark-cand-text' : ''">{{ displayPinyinBuffer }}</text>
          </div>
          <scroller class="candidate-scroll" scroll-direction="horizontal" show-scrollbar="false">
            <div class="candidate-inner">
              <div
                  v-for="candidate in candidates"
                  :key="candidate.word"
                  class="candidate-word"
                  :class="[darkTheme ? 't-dark-cand-word' : '', isKeyPressed('candidate-' + candidate.rimeIndex + '-' + candidate.word) ? (darkTheme ? 't-key-pressed-dark' : 'key-pressed') : '']"
                  @touchstart="onCandidateTouch('down', candidate, $event)"
                  @touchmove="onCandidateTouch('move', candidate, $event)"
                  @touchend="onCandidateTouch('up', candidate, $event)"
                  @touchcancel="onCandidateTouch('cancel', candidate, $event)"
                  @click="onCandidateTap($event, candidate)"
                >
                <text class="candidate-text" :class="darkTheme ? 't-dark-cand-text' : ''">{{ candidate.word }}</text>
              </div>
            </div>
          </scroller>
          <div class="close-candidate" :class="darkTheme ? 't-dark-close' : ''" @click="resetPinyinState()">
            <text class="close-icon" :class="darkTheme ? 't-dark-close-icon' : ''">×</text>
          </div>
        </div>
        <div class="rime-status-box" :class="darkTheme ? 't-dark-cand' : ''" v-else-if="isChineseLayout && !dictReady">
          <text class="rime-status-text" :class="darkTheme ? 't-dark-rime-text' : ''">{{ dictBuilding ? '正在构建词库索引…' : ('未导入词库：请把词库文件（单字 8105.dict.yaml + 词组 base.dict.yaml，或 .txt）推送到 ' + dictDir + ' 后重试') }}</text>
          <div class="rime-retry" @click="retryDict"><text class="rime-retry-text">重试</text></div>
        </div>
      </div>

      <div class="keys-container" :class="darkTheme ? 't-dark-keys' : ''">

        <!-- 英文键盘 -->
        <div class="keys-area" v-if="currentLayout === 'en'">
          <div class="flex-row">
            <div class="key" v-for="char in keysRow1" :key="char" :class="[darkTheme ? 't-dark' : '', isKeyPressed('en-' + char) ? (darkTheme ? 't-key-pressed-dark' : 'key-pressed') : '']" @touchstart="onVirtualKeyTouch('down', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @touchmove="onVirtualKeyTouch('move', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @touchend="onVirtualKeyTouch('up', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @touchcancel="onVirtualKeyTouch('cancel', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @click="onVirtualKeyClick('en-' + char, 'insert', getCase(char))">
              <text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">{{ getCase(char) }}</text>
            </div>
          </div>
          <div class="flex-row row-padded">
            <div class="key" v-for="char in keysRow2" :key="char" :class="[darkTheme ? 't-dark' : '', isKeyPressed('en-' + char) ? (darkTheme ? 't-key-pressed-dark' : 'key-pressed') : '']" @touchstart="onVirtualKeyTouch('down', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @touchmove="onVirtualKeyTouch('move', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @touchend="onVirtualKeyTouch('up', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @touchcancel="onVirtualKeyTouch('cancel', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @click="onVirtualKeyClick('en-' + char, 'insert', getCase(char))">
              <text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">{{ getCase(char) }}</text>
            </div>
          </div>
          <div class="flex-row">
            <div class="key special" :class="[darkTheme ? 't-dark-sp' : '', (darkTheme && isKeyPressed('sp-en-tab')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-en-tab', '', 'insert', '    ', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-en-tab', '', 'insert', '    ', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-en-tab', '', 'insert', '    ', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-en-tab', '', 'insert', '    ', $event, false)" @click="onVirtualKeyClick('sp-en-tab', 'insert', '    ')"><text class="special-text" :class="darkTheme ? 't-dark-sp-text' : ''">Tab</text></div>
            <div class="key" v-for="char in keysRow3" :key="char" :class="[darkTheme ? 't-dark' : '', isKeyPressed('en-' + char) ? (darkTheme ? 't-key-pressed-dark' : 'key-pressed') : '']" @touchstart="onVirtualKeyTouch('down', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @touchmove="onVirtualKeyTouch('move', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @touchend="onVirtualKeyTouch('up', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @touchcancel="onVirtualKeyTouch('cancel', 'en-' + char, getCase(char), 'insert', getCase(char), $event, true)" @click="onVirtualKeyClick('en-' + char, 'insert', getCase(char))">
              <text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">{{ getCase(char) }}</text>
            </div>
            <div class="key special" :class="[darkTheme ? 't-dark-sp' : '', (darkTheme && isKeyPressed('sp-en-del')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-en-del', '', 'backspace', '', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-en-del', '', 'backspace', '', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-en-del', '', 'backspace', '', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-en-del', '', 'backspace', '', $event, false)" @click="onVirtualKeyClick('sp-en-del', 'backspace', '')"><text class="special-text" :class="darkTheme ? 't-dark-sp-text' : ''">DEL</text></div>
          </div>
          <div class="flex-row">
            <div class="key special" :class="[isShifted ? 'toggle-active' : '', (!isShifted && darkTheme) ? 't-dark-sp' : '', (!isShifted && darkTheme && isKeyPressed('sp-en-shift')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-en-shift', '', 'shift', '', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-en-shift', '', 'shift', '', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-en-shift', '', 'shift', '', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-en-shift', '', 'shift', '', $event, false)" @click="onVirtualKeyClick('sp-en-shift', 'shift', '')">
              <text class="special-text" :class="[isShifted ? 'text-white' : '', (!isShifted && darkTheme) ? 't-dark-sp-text' : '']">Shift</text>
            </div>
            <div class="key space" :class="[darkTheme ? 't-dark' : '', (darkTheme && isKeyPressed('sp-en-space')) ? 't-key-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-en-space', '', 'insert', ' ', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-en-space', '', 'insert', ' ', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-en-space', '', 'insert', ' ', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-en-space', '', 'insert', ' ', $event, false)" @click="onVirtualKeyClick('sp-en-space', 'insert', ' ')"><text class="special-text" :class="darkTheme ? 't-dark-sp-text' : ''">Space</text></div>
            <div class="key special" :class="[darkTheme ? 't-dark-sp' : '', (darkTheme && isKeyPressed('sp-en-dot')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-en-dot', '', 'insert', '.', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-en-dot', '', 'insert', '.', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-en-dot', '', 'insert', '.', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-en-dot', '', 'insert', '.', $event, false)" @click="onVirtualKeyClick('sp-en-dot', 'insert', '.')"><text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">.</text></div>
            <div class="key action" :class="[darkTheme ? 't-dark-action' : '', (darkTheme && isKeyPressed('sp-en-enter')) ? 't-action-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-en-enter', '', 'insert', '\n', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-en-enter', '', 'insert', '\n', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-en-enter', '', 'insert', '\n', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-en-enter', '', 'insert', '\n', $event, false)" @click="onVirtualKeyClick('sp-en-enter', 'insert', '\n')"><text class="action-text">Enter</text></div>
          </div>
        </div>

        <!-- 中文键盘 -->
        <div class="keys-area" v-if="currentLayout === 'cn'">
          <div class="flex-row">
            <div class="key cn-key" v-for="char in keysRow1" :key="char" :class="[darkTheme ? 't-dark' : '', isKeyPressed('cn-' + char) ? (darkTheme ? 't-key-pressed-dark' : 'key-pressed') : '']" @touchstart="onVirtualKeyTouch('down', 'cn-' + char, char, 'pinyin', char, $event, true)" @touchmove="onVirtualKeyTouch('move', 'cn-' + char, char, 'pinyin', char, $event, true)" @touchend="onVirtualKeyTouch('up', 'cn-' + char, char, 'pinyin', char, $event, true)" @touchcancel="onVirtualKeyTouch('cancel', 'cn-' + char, char, 'pinyin', char, $event, true)" @click="onVirtualKeyClick('cn-' + char, 'pinyin', char)">
              <text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">{{ char }}</text>
            </div>
          </div>
          <div class="flex-row row-padded">
            <div class="key cn-key" v-for="char in keysRow2" :key="char" :class="[darkTheme ? 't-dark' : '', isKeyPressed('cn-' + char) ? (darkTheme ? 't-key-pressed-dark' : 'key-pressed') : '']" @touchstart="onVirtualKeyTouch('down', 'cn-' + char, char, 'pinyin', char, $event, true)" @touchmove="onVirtualKeyTouch('move', 'cn-' + char, char, 'pinyin', char, $event, true)" @touchend="onVirtualKeyTouch('up', 'cn-' + char, char, 'pinyin', char, $event, true)" @touchcancel="onVirtualKeyTouch('cancel', 'cn-' + char, char, 'pinyin', char, $event, true)" @click="onVirtualKeyClick('cn-' + char, 'pinyin', char)">
              <text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">{{ char }}</text>
            </div>
          </div>
          <div class="flex-row">
            <div class="key special" :class="[isFilterOn ? 'toggle-active' : '', (!isFilterOn && darkTheme) ? 't-dark-sp' : '', (!isFilterOn && darkTheme && isKeyPressed('sp-cn-filter')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-cn-filter', '', 'filter', '', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-cn-filter', '', 'filter', '', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-cn-filter', '', 'filter', '', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-cn-filter', '', 'filter', '', $event, false)" @click="onVirtualKeyClick('sp-cn-filter', 'filter', '')">
              <text class="special-text" :class="[isFilterOn ? 'text-white' : '', (!isFilterOn && darkTheme) ? 't-dark-sp-text' : '']">Filter</text>
            </div>
            <div class="key cn-key" v-for="char in keysRow3" :key="char" :class="[darkTheme ? 't-dark' : '', isKeyPressed('cn-' + char) ? (darkTheme ? 't-key-pressed-dark' : 'key-pressed') : '']" @touchstart="onVirtualKeyTouch('down', 'cn-' + char, char, 'pinyin', char, $event, true)" @touchmove="onVirtualKeyTouch('move', 'cn-' + char, char, 'pinyin', char, $event, true)" @touchend="onVirtualKeyTouch('up', 'cn-' + char, char, 'pinyin', char, $event, true)" @touchcancel="onVirtualKeyTouch('cancel', 'cn-' + char, char, 'pinyin', char, $event, true)" @click="onVirtualKeyClick('cn-' + char, 'pinyin', char)">
              <text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">{{ char }}</text>
            </div>
            <div class="key special" :class="[darkTheme ? 't-dark-sp' : '', (darkTheme && isKeyPressed('sp-cn-del')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-cn-del', '', 'cnBack', '', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-cn-del', '', 'cnBack', '', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-cn-del', '', 'cnBack', '', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-cn-del', '', 'cnBack', '', $event, false)" @click="onVirtualKeyClick('sp-cn-del', 'cnBack', '')"><text class="special-text" :class="darkTheme ? 't-dark-sp-text' : ''">DEL</text></div>
          </div>
          <div class="flex-row">
            <div class="key special" :class="[darkTheme ? 't-dark-sp' : '', (darkTheme && isKeyPressed('sp-cn-comma')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-cn-comma', '', 'insert', '，', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-cn-comma', '', 'insert', '，', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-cn-comma', '', 'insert', '，', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-cn-comma', '', 'insert', '，', $event, false)" @click="onVirtualKeyClick('sp-cn-comma', 'insert', '，')"><text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">，</text></div>
            <div class="key space" :class="[darkTheme ? 't-dark' : '', (darkTheme && isKeyPressed('sp-cn-space')) ? 't-key-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-cn-space', '', 'space', '', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-cn-space', '', 'space', '', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-cn-space', '', 'space', '', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-cn-space', '', 'space', '', $event, false)" @click="onVirtualKeyClick('sp-cn-space', 'space', '')"><text class="special-text" :class="darkTheme ? 't-dark-sp-text' : ''">拼音/Space</text></div>
            <div class="key special" :class="[darkTheme ? 't-dark-sp' : '', (darkTheme && isKeyPressed('sp-cn-period')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-cn-period', '', 'insert', '。', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-cn-period', '', 'insert', '。', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-cn-period', '', 'insert', '。', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-cn-period', '', 'insert', '。', $event, false)" @click="onVirtualKeyClick('sp-cn-period', 'insert', '。')"><text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">。</text></div>
            <div class="key action" :class="[darkTheme ? 't-dark-action' : '', (darkTheme && isKeyPressed('sp-cn-enter')) ? 't-action-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-cn-enter', '', 'enter', '', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-cn-enter', '', 'enter', '', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-cn-enter', '', 'enter', '', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-cn-enter', '', 'enter', '', $event, false)" @click="onVirtualKeyClick('sp-cn-enter', 'enter', '')"><text class="action-text">换行</text></div>
          </div>
        </div>

        <!-- 九键 -->
        <div class="keys-area" v-if="currentLayout === '9'">
          <div class="flex-row">
             <div class="key-wrapper w-25">
                <div class="key special-dark" :class="[darkTheme ? 't-dark-sp' : '', !darkTheme ? 't-light-special-dark' : '', (darkTheme && isKeyPressed('sp-t9-del')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-t9-del', '', 'cnBack', '', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-t9-del', '', 'cnBack', '', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-t9-del', '', 'cnBack', '', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-t9-del', '', 'cnBack', '', $event, false)" @click="onVirtualKeyClick('sp-t9-del', 'cnBack', '')"><text class="special-text" :class="darkTheme ? 't-dark-sp-text' : ''">DEL</text></div>
             </div>
             <div class="key-wrapper w-25">
                <div class="key special-dark" :class="[darkTheme ? 't-dark-sp' : '', !darkTheme ? 't-light-special-dark' : '', (darkTheme && isKeyPressed('sp-t9-retry')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-t9-retry', '', 'reset', '', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-t9-retry', '', 'reset', '', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-t9-retry', '', 'reset', '', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-t9-retry', '', 'reset', '', $event, false)" @click="onVirtualKeyClick('sp-t9-retry', 'reset', '')"><text class="special-text" :class="darkTheme ? 't-dark-sp-text' : ''">重输</text></div>
             </div>
             <div class="key-wrapper w-25" v-for="(k, i) in t9KeysSlice1" :key="i">
                <div class="key t9-key" :class="[darkTheme ? 't-dark' : '', isKeyPressed('t9-' + k.num) ? (darkTheme ? 't-key-pressed-dark' : 'key-pressed') : '']" @touchstart="onVirtualKeyTouch('down', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @touchmove="onVirtualKeyTouch('move', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @touchend="onVirtualKeyTouch('up', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @touchcancel="onVirtualKeyTouch('cancel', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @click="onVirtualKeyClick('t9-' + k.num, 'pinyin', k.char)">
                  <text class="t9-sub" :class="darkTheme ? 't-dark-t9-sub' : ''">{{ k.num }}</text><text class="t9-main" :class="darkTheme ? 't-dark-key-text' : ''">{{ k.main }}</text>
                </div>
             </div>
          </div>
          <div class="flex-row">
             <div class="key-wrapper w-25">
                <div class="key special-dark" :class="[darkTheme ? 't-dark-sp' : '', !darkTheme ? 't-light-special-dark' : '', (darkTheme && isKeyPressed('sp-t9-comma')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-t9-comma', '', 'insert', '，', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-t9-comma', '', 'insert', '，', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-t9-comma', '', 'insert', '，', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-t9-comma', '', 'insert', '，', $event, false)" @click="onVirtualKeyClick('sp-t9-comma', 'insert', '，')"><text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">，</text></div>
             </div>
             <div class="key-wrapper w-25" v-for="(k, i) in t9KeysSlice2" :key="i">
                <div class="key t9-key" :class="[darkTheme ? 't-dark' : '', isKeyPressed('t9-' + k.num) ? (darkTheme ? 't-key-pressed-dark' : 'key-pressed') : '']" @touchstart="onVirtualKeyTouch('down', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @touchmove="onVirtualKeyTouch('move', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @touchend="onVirtualKeyTouch('up', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @touchcancel="onVirtualKeyTouch('cancel', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @click="onVirtualKeyClick('t9-' + k.num, 'pinyin', k.char)">
                  <text class="t9-sub" :class="darkTheme ? 't-dark-t9-sub' : ''">{{ k.num }}</text><text class="t9-main" :class="darkTheme ? 't-dark-key-text' : ''">{{ k.main }}</text>
                </div>
             </div>
          </div>
          <div class="flex-row">
             <div class="key-wrapper w-25">
                <div class="key special-dark" :class="[darkTheme ? 't-dark-sp' : '', !darkTheme ? 't-light-special-dark' : '', (darkTheme && isKeyPressed('sp-t9-period')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-t9-period', '', 'insert', '。', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-t9-period', '', 'insert', '。', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-t9-period', '', 'insert', '。', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-t9-period', '', 'insert', '。', $event, false)" @click="onVirtualKeyClick('sp-t9-period', 'insert', '。')"><text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">。</text></div>
             </div>
             <div class="key-wrapper w-25" v-for="(k, i) in t9KeysSlice3" :key="i">
                <div class="key t9-key" :class="[darkTheme ? 't-dark' : '', isKeyPressed('t9-' + k.num) ? (darkTheme ? 't-key-pressed-dark' : 'key-pressed') : '']" @touchstart="onVirtualKeyTouch('down', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @touchmove="onVirtualKeyTouch('move', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @touchend="onVirtualKeyTouch('up', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @touchcancel="onVirtualKeyTouch('cancel', 't9-' + k.num, k.num, 'pinyin', k.char, $event, true)" @click="onVirtualKeyClick('t9-' + k.num, 'pinyin', k.char)">
                  <text class="t9-sub" :class="darkTheme ? 't-dark-t9-sub' : ''">{{ k.num }}</text><text class="t9-main" :class="darkTheme ? 't-dark-key-text' : ''">{{ k.main }}</text>
                </div>
             </div>
          </div>
        </div>

        <!-- 数字键盘 -->
        <div class="keys-area" v-if="currentLayout === 'num'">
          <div class="flex-row" v-for="(row, rIndex) in numPadRows" :key="rIndex">
             <div class="key-wrapper w-20" v-for="(item, cIndex) in row" :key="cIndex">
                <div class="key" :class="[item.cls || '', darkTheme ? (item.cls === 'special' ? 't-dark-sp' : (item.cls === 'action' ? 't-dark-action' : 't-dark')) : '', isKeyPressed('num-' + item.label) ? (darkTheme ? (item.cls === 'action' ? 't-action-pressed-dark' : (item.cls === 'special' ? 't-sp-pressed-dark' : 't-key-pressed-dark')) : 'key-pressed') : '']" @touchstart="onVirtualKeyTouch('down', 'num-' + item.label, item.label, 'generic', item, $event, !item.type)" @touchmove="onVirtualKeyTouch('move', 'num-' + item.label, item.label, 'generic', item, $event, !item.type)" @touchend="onVirtualKeyTouch('up', 'num-' + item.label, item.label, 'generic', item, $event, !item.type)" @touchcancel="onVirtualKeyTouch('cancel', 'num-' + item.label, item.label, 'generic', item, $event, !item.type)" @click="onVirtualKeyClick('num-' + item.label, 'generic', item)">
                   <text :class="[item.cls === 'action' ? 'action-text' : (item.cls === 'special' ? 'special-text' : 'key-text'), darkTheme ? (item.cls === 'action' ? '' : (item.cls === 'special' ? 't-dark-sp-text' : 't-dark-key-text')) : '']">{{ item.label }}</text>
                </div>
             </div>
          </div>
        </div>

        <!-- 符号键盘 -->
        <div class="keys-area" v-if="currentLayout === 'sym'">
          <div class="flex-row" v-for="(row, rIndex) in symRows" :key="rIndex">
             <div class="key-wrapper w-20" v-for="(sym, cIndex) in row" :key="cIndex">
                <div class="key" :class="[darkTheme ? 't-dark' : '', isKeyPressed('sym-' + sym) ? (darkTheme ? 't-key-pressed-dark' : 'key-pressed') : '']" @touchstart="onVirtualKeyTouch('down', 'sym-' + sym, sym, 'insert', sym, $event, true)" @touchmove="onVirtualKeyTouch('move', 'sym-' + sym, sym, 'insert', sym, $event, true)" @touchend="onVirtualKeyTouch('up', 'sym-' + sym, sym, 'insert', sym, $event, true)" @touchcancel="onVirtualKeyTouch('cancel', 'sym-' + sym, sym, 'insert', sym, $event, true)" @click="onVirtualKeyClick('sym-' + sym, 'insert', sym)">
                   <text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">{{ sym }}</text>
                </div>
             </div>
          </div>
          <div class="flex-row">
            <div class="key-wrapper w-20"><div class="key special" :class="[isSymEn ? 'toggle-active' : '', (!isSymEn && darkTheme) ? 't-dark-sp' : '', (!isSymEn && darkTheme && isKeyPressed('sp-sym-mode')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-sym-mode', '', 'symMode', '', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-sym-mode', '', 'symMode', '', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-sym-mode', '', 'symMode', '', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-sym-mode', '', 'symMode', '', $event, false)" @click="onVirtualKeyClick('sp-sym-mode', 'symMode', '')"><text class="special-text" :class="[isSymEn?'text-white':'', (!isSymEn && darkTheme) ? 't-dark-sp-text' : '']">中/英</text></div></div>
            <div class="key-wrapper w-20"><div class="key" :class="[darkTheme ? 't-dark' : '', (darkTheme && isKeyPressed('sp-sym-hash')) ? 't-key-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-sym-hash', '', 'insert', '#', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-sym-hash', '', 'insert', '#', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-sym-hash', '', 'insert', '#', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-sym-hash', '', 'insert', '#', $event, false)" @click="onVirtualKeyClick('sp-sym-hash', 'insert', '#')"><text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">#</text></div></div>
            <div class="key-wrapper w-20"><div class="key" :class="[darkTheme ? 't-dark' : '', (darkTheme && isKeyPressed('sp-sym-amp')) ? 't-key-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-sym-amp', '', 'insert', '&', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-sym-amp', '', 'insert', '&', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-sym-amp', '', 'insert', '&', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-sym-amp', '', 'insert', '&', $event, false)" @click="onVirtualKeyClick('sp-sym-amp', 'insert', '&')"><text class="key-text" :class="darkTheme ? 't-dark-key-text' : ''">&</text></div></div>
            <div class="key-wrapper w-20"><div class="key special" :class="[darkTheme ? 't-dark-sp' : '', (darkTheme && isKeyPressed('sp-sym-del')) ? 't-sp-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-sym-del', '', 'backspace', '', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-sym-del', '', 'backspace', '', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-sym-del', '', 'backspace', '', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-sym-del', '', 'backspace', '', $event, false)" @click="onVirtualKeyClick('sp-sym-del', 'backspace', '')"><text class="special-text" :class="darkTheme ? 't-dark-sp-text' : ''">DEL</text></div></div>
            <div class="key-wrapper w-20"><div class="key action" :class="[darkTheme ? 't-dark-action' : '', (darkTheme && isKeyPressed('sp-sym-enter')) ? 't-action-pressed-dark' : '']" @touchstart="onVirtualKeyTouch('down', 'sp-sym-enter', '', 'insert', '\n', $event, false)" @touchmove="onVirtualKeyTouch('move', 'sp-sym-enter', '', 'insert', '\n', $event, false)" @touchend="onVirtualKeyTouch('up', 'sp-sym-enter', '', 'insert', '\n', $event, false)" @touchcancel="onVirtualKeyTouch('cancel', 'sp-sym-enter', '', 'insert', '\n', $event, false)" @click="onVirtualKeyClick('sp-sym-enter', 'insert', '\n')"><text class="action-text">Enter</text></div></div>
          </div>
        </div>

        <!-- 编辑键盘 -->
        <div class="keys-area" v-if="currentLayout === 'edit'">
           <div class="flex-row" v-for="(row, rIndex) in editRows" :key="rIndex">
             <div class="key-wrapper w-20" v-for="(item, cIndex) in row" :key="cIndex">
                <div 
                  class="key edit-key" 
                  :class="[
                     item.highlight ? 'edit-highlight' : '', 
                     (item.action === 'select' && selectionActive) ? 'toggle-active' : '',
                     darkTheme ? (item.highlight ? 't-dark-edit-highlight' : (item.action === 'select' && selectionActive ? '' : 't-dark-edit')) : ''
                  ]" 
                  @click="handleEditAction(item)"
                >
                   <text 
                     class="small-text" 
                     :class="[
                       item.highlight ? 'text-white' : '',
                       (item.action === 'select' && selectionActive) ? 'text-white' : '',
                       (!item.highlight && !(item.action === 'select' && selectionActive) && darkTheme) ? 't-dark-small-text' : ''
                     ]"
                   >{{ item.label }}</text>
                </div>
             </div>
           </div>
        </div>

        <!-- 粘贴板键盘 -->
        <div class="keys-area clip-area" v-if="currentLayout === 'clip'">
          <div class="clip-header-row" :class="darkTheme ? 't-dark-clip-head' : ''">
            <text class="clip-header-text" :class="darkTheme ? 't-dark-clip-head-text' : ''">粘贴板历史（点击条目插入）</text>
            <div class="clip-clear-btn" @click="clearClipboardHistory">
              <text class="clip-clear-text">清空</text>
            </div>
          </div>
          <scroller class="clip-list-scroll" scroll-direction="vertical" show-scrollbar="true">
            <div v-if="clipboardHistory.length === 0" class="clip-empty-row">
              <text class="clip-empty-text">暂无记录，复制内容后自动添加</text>
            </div>
            <div 
              v-for="(item, index) in clipboardHistory" 
              :key="index"
              class="clip-item"
              :class="darkTheme ? 't-dark-clip-item' : ''"
              @click="pasteFromHistory(index)"
            >
              <div class="clip-item-left">
                <text class="clip-index-text">{{ index + 1 }}</text>
                <text class="clip-item-text" :class="darkTheme ? 't-dark-clip-text' : ''" :lines="2">{{ clipPreview(item) }}</text>
              </div>
              <div class="clip-item-del" @click.stop="removeClipItem(index)">
                <text class="clip-del-icon">×</text>
              </div>
            </div>
          </scroller>
        </div>

        <!-- 扫词键盘 -->
        <div class="keys-area scan-area" v-if="currentLayout === 'scan'">
          <scroller class="scan-result-scroll" :class="darkTheme ? 't-dark-scan-scroll' : ''" scroll-direction="vertical" show-scrollbar="true">
            <text class="scan-result-text" :class="[darkTheme ? 't-dark-scan-text' : '', scanErrorHint ? 'scan-error-text' : '']">{{ scanHint || scanText || '把笔头对准文字，按下笔尖扫描' }}</text>
          </scroller>
          <div class="scan-insert-row">
            <div class="scan-toggle-btn" :class="[scanSwitchOn ? 'scan-toggle-btn-on' : '', (!scanSwitchOn && darkTheme) ? 't-dark-scan-btn' : '']" @click="toggleScan">
              <text class="scan-toggle-text" :class="darkTheme ? 't-dark-scan-btn-text' : ''">{{ scanSwitchOn ? '扫描开' : '扫描关' }}</text>
            </div>
            <div class="scan-multiline-btn" :class="[scanMethodActive === SCAN_METHOD_MULTI_LINE ? 'scan-multiline-btn-on' : '', darkTheme ? 't-dark-scan-btn' : '']" @click="startMultiLineScan">
              <text class="scan-multiline-text" :class="darkTheme ? 't-dark-scan-btn-text' : ''">{{ scanMethodActive === SCAN_METHOD_MULTI_LINE ? '多行扫描中' : '多行扫描' }}</text>
            </div>
            <div class="scan-insert-btn" :class="darkTheme ? 't-dark-scan-btn' : ''" @click="insertScanText">
              <text class="scan-insert-text" :class="darkTheme ? 't-dark-scan-btn-text' : ''">插入</text>
            </div>
            <div class="scan-clear-btn" :class="darkTheme ? 't-dark-scan-btn' : ''" @click="clearScanText">
              <text class="scan-clear-text" :class="darkTheme ? 't-dark-scan-btn-text' : ''">清空</text>
            </div>
          </div>
        </div>

      </div>

      <!-- 万象词库下载遮罩：盖住选项卡与键盘区，未完成前禁止一切输入 -->
      <div class="dict-download-mask" v-if="dictDownloading" @click="onDictMaskTap">
        <div class="dict-download-card">
          <text class="dict-download-title">正在下载词库{{ dictProgressLabel }}</text>
          <div class="dict-progress-track">
            <div class="dict-progress-fill" :style="{ width: dictProgress >= 0 ? dictProgress + '%' : '30%' }"></div>
          </div>
          <text class="dict-download-hint">首次下载约 30MB，完成后即可输入</text>
        </div>
      </div>
    </div>
  </div>
</template>

<script>

import { submitKeyboardResult } from '../../utils/keyboard';
import { DICT_DIR, ensureDictIndex, getDictStatus, lookupPinyinAsync, lookupT9Async } from '../../utils/pinyinDict';
import { clearLearning, lastCommitted, loadLearning, predictNext, recordCommit, rerank } from '../../utils/kbdLearn';
import { exec, readText, shellQuote, writeText } from '../../utils/nativeShell';

const CLIPBOARD_PATH = '/userdisk/.cheymin/keyboard/clipboard.json';

const T9_KEYS = [
  {char: 'a', num: '2', main: 'ABC'}, {char: 'd', num: '3', main: 'DEF'},
  {char: 'g', num: '4', main: 'GHI'}, {char: 'j', num: '5', main: 'JKL'},
  {char: 'm', num: '6', main: 'MNO'}, {char: 'p', num: '7', main: 'PQRS'},
  {char: 't', num: '8', main: 'TUV'}, {char: 'w', num: '9', main: 'WXYZ'}
];

function charToT9Digit(c) {
  if (!c) return '0';
  if (c >= 'a' && c <= 'c') return '2';
  if (c >= 'd' && c <= 'f') return '3';
  if (c >= 'g' && c <= 'i') return '4';
  if (c >= 'j' && c <= 'l') return '5';
  if (c >= 'm' && c <= 'o') return '6';
  if (c >= 'p' && c <= 's') return '7';
  if (c >= 't' && c <= 'v') return '8';
  if (c >= 'w' && c <= 'z') return '9';
  return '0';
}

export default {
  name: 'keyboard',
  data() {
    return {
      requestId: '',
      maxlength: 2048,
      placeholder: '请输入',
      finished: false,
      darkTheme: true,
      keyboardLayout: { compact: false, styleLeftWidth: 260 },
      content: '',
      cursorIdx: 0,
      cursorVisible: true,
      selectionActive: false,
      selectionAnchor: -1,
      displayScrollerH: 0,
      charWidth: 12.8,
      displayOverflow: false,
      currentLayout: 'en',
      pinyinBuffer: '',
      candidateList: [],
      predictionList: [],
      learnConfirm: false,
      learnConfirmTimer: null,
      tabs: [
        { id: 'en', name: '英' },
        { id: 'cn', name: '中' },
        { id: '9', name: '九' },
        { id: 'num', name: '数' },
        { id: 'sym', name: '符' },
        { id: 'edit', name: '编' },
        { id: 'clip', name: '贴' }
      ],
      isShifted: false,
      isFilterOn: false,
      isSymEn: false,
      keysRow1: ['q','w','e','r','t','y','u','i','o','p'],
      keysRow2: ['a','s','d','f','g','h','j','k','l'],
      keysRow3: ['z','x','c','v','b','n','m'],
      t9AllKeys: T9_KEYS,
      cnSyms: ['，','。','？','！','…','：','、','“','”','~','（','）','《','》','@'],
      enSyms: [',', '.', '?', '!', '^', ':', ';', '"', "'", '`', '(', ')', '<', '>', '@'],
      numPadRows: [
        [{label: '1', val: '1'}, {label: '2', val: '2'}, {label: '3', val: '3'}, {label: '+', val: '+'}, {label: '-', val: '-'}],
        [{label: '4', val: '4'}, {label: '5', val: '5'}, {label: '6', val: '6'}, {label: '*', val: '*'}, {label: '/', val: '/'}],
        [{label: '7', val: '7'}, {label: '8', val: '8'}, {label: '9', val: '9'}, {label: '=', val: '='}, {label: '%', val: '%'}],
        [{label: '∞', val: '∞', cls: 'special'}, {label: '0', val: '0'}, {label: '.', val: '.'}, {label: 'DEL', type: 'back', cls: 'special'}, {label: 'Enter', type: 'enter', cls: 'action'}]
      ],
      editRows: [
        [{label: 'Copy', action: 'copy'}, {label: '↑', action: 'up', highlight: true}, {label: 'Paste', action: 'paste'}, {label: 'Clear', action: 'clear'}],
        [{label: '←', action: 'left', highlight: true}, {label: '↓', action: 'down', highlight: true}, {label: '→', action: 'right', highlight: true}, {label: 'Enter', action: 'enter', highlight: true}],
        [{label: '|◀', action: 'start'}, {label: '▶|', action: 'end'}, {label: 'Select', action: 'select'}, {label: 'DEL', action: 'backspace', highlight: true}]
      ],
      clipboard: '',
      clipboardHistory: [],
      clipMaxHistory: 50,
      clearConfirmTimer: null,
      inputMode: 'text',
      floating: false,
      rimeEngineState: 'ready',
      rimeStatusText: '',
      userWordFreq: {},
      userWordDict: [],
      // 扫词占位（本设备未接入扫词桥接时给出提示）
      scans: null,
      scanSwitchOn: false,
      scanEnabled: false,
      scanning: false,
      scanText: '',
      scanHint: '',
      scanErrorHint: false,
      scanMethodActive: null,
      lastScanMethod: 0,
      dictDownloading: false,
      dictProgress: 0,
      dictProgressLabel: '',
      dictReady: false,
      dictBuilding: false,
      dictSource: '',
      dictHint: '',
      dictDir: DICT_DIR,
      dictSeq: 0,
      clipSaveTimer: null,
      _charTapped: false,
      _lastTouchKey: '',
      _lastTouchAt: 0,
      _lastCandAt: 0,
      // 设备上的 click 会在 touchend 之后延迟几百毫秒才派发；
      // 一旦确认这台设备会派发 touch 事件，click 一律忽略，只保留触摸这一条输入路径，
      // 否则按键/候选词会被插入两次（打一个「我」出来两个「我」）。
      _touchDevice: false,
      _candTimer: null
    };
  },
  computed: {
    leftPanelStyle() {
      return { width: (this.keyboardLayout.styleLeftWidth || 260) + 'px' };
    },
    keyboardPanelStyle() {
      return {};
    },
    displayContent() {
      return this.content || '';
    },
    displayPinyinBuffer() {
      return this.pinyinBuffer;
    },
    candidates() {
      // 拼音缓冲为空时，候选栏让位给「下一词」预测
      return this.candidateList.length > 0 ? this.candidateList : this.predictionList;
    },
    isChineseLayout() {
      return this.currentLayout === 'cn' || this.currentLayout === '9';
    },
    selectionLength() {
      if (!this.selectionActive || this.selectionAnchor < 0) return 0;
      return Math.abs(this.cursorIdx - this.selectionAnchor);
    },
    selectionRange() {
      if (!this.selectionActive || this.selectionAnchor < 0) return [0, 0];
      return [Math.min(this.selectionAnchor, this.cursorIdx), Math.max(this.selectionAnchor, this.cursorIdx)];
    },
    renderLines() {
      const chars = Array.from(this.content || '');
      const cols = 18;
      const range = this.selectionRange;
      const lines = [];
      let line = [];
      const pushLine = () => { lines.push(line); line = []; };
      for (let i = 0; i <= chars.length; i++) {
        if (i === this.cursorIdx && this.cursorVisible) {
          if (line.length >= cols) pushLine();
          line.push({ type: 'cursor', char: ' ', pos: i, isSelect: false });
        }
        if (i < chars.length) {
          const ch = chars[i];
          const isSelect = this.selectionActive && i >= range[0] && i < range[1];
          if (line.length >= cols) pushLine();
          line.push({ type: 'text', char: ch, pos: i, isSelect: isSelect });
        }
      }
      if (line.length === 0) line.push({ type: 'cursor', char: ' ', pos: this.cursorIdx, isSelect: false });
      lines.push(line);
      return lines;
    },
    t9KeysSlice1() { return this.t9AllKeys.slice(0, 2); },
    t9KeysSlice2() { return this.t9AllKeys.slice(2, 5); },
    t9KeysSlice3() { return this.t9AllKeys.slice(5, 8); },
    currentSymbolSet() { return this.isSymEn ? this.enSyms : this.cnSyms; },
    symRows() {
      const all = this.currentSymbolSet;
      return [all.slice(0, 5), all.slice(5, 10), all.slice(10, 15)];
    }
  },
  mounted() {
    const page = this.$page || {};
    const options = page.loadOptions || page.options || {};
    this.requestId = String(options.id || '');
    this.content = String(options.value || '');
    this.placeholder = String(options.placeholder || '请输入');
    this.maxlength = Number(options.maxlength) > 0 ? Number(options.maxlength) : 2048;
    this.cursorIdx = this.content.length;
    this.cursorVisible = true;
    this.loadClipboardHistory();
    this.refreshDict();
    // 读写学习记录只是本地小文件，异步加载，不阻塞键盘弹出
    loadLearning().catch(function () {});
  },
  beforeUnmount() {
    if (!this.finished) {
      this.finished = true;
      if (this.requestId) submitKeyboardResult(this.requestId, { confirmed: false, text: '' }).catch(function () {});
    }
  },
  methods: {
    getLoadOption(key, fallback) {
      try {
        const page = this.$page || {};
        const options = page.loadOptions || page.options || {};
        return options[key] === undefined ? fallback : options[key];
      } catch (e) { return fallback; }
    },
    finishKeyboardPage() {
      try { if (this.$page && typeof this.$page.finish === 'function') this.$page.finish(); } catch (e) {}
    },
    confirmAndReturn() {
      if (this.finished) return;
      this.finished = true;
      const self = this;
      let closed = false;
      const close = function () {
        if (closed) return;
        closed = true;
        self.finishKeyboardPage();
      };
      setTimeout(close, 1500);
      if (this.requestId) {
        submitKeyboardResult(this.requestId, { confirmed: true, text: this.content }).then(close, close);
      } else close();
    },
    cancelAndReturn() {
      if (this.finished) return;
      this.finished = true;
      const self = this;
      let closed = false;
      const close = function () {
        if (closed) return;
        closed = true;
        self.finishKeyboardPage();
      };
      setTimeout(close, 1500);
      if (this.requestId) {
        submitKeyboardResult(this.requestId, { confirmed: false, text: '' }).then(close, close);
      } else close();
    },
    onDisplayTap() { this.focusEnd(); },
    onCharTap(item) {
      if (!item || typeof item.pos !== 'number') return;
      this._charTapped = true;
      if (item.type === 'cursor') return;
      this.cursorIdx = item.pos;
    },
    moveCursor(direction) {
      const len = this.content.length;
      if (direction === 'left') { if (this.cursorIdx > 0) this.cursorIdx--; }
      else if (direction === 'right') { if (this.cursorIdx < len) this.cursorIdx++; }
      else if (direction === 'start') this.cursorIdx = 0;
      else if (direction === 'end') this.cursorIdx = len;
      else if (direction === 'up') {
        const cols = 18;
        this.cursorIdx = Math.max(0, this.cursorIdx - cols);
      } else if (direction === 'down') {
        const cols = 18;
        this.cursorIdx = Math.min(len, this.cursorIdx + cols);
      }
    },
    focusEnd() { this.cursorIdx = this.content.length; this.exitSelectionMode(); },
    toggleTheme() { this.darkTheme = !this.darkTheme; },
    toggleFilter() { this.isFilterOn = !this.isFilterOn; },
    toggleSymMode() { this.isSymEn = !this.isSymEn; },
    toggleShift() { this.isShifted = !this.isShifted; },
    getCase(char) { return this.isShifted ? String(char).toUpperCase() : String(char).toLowerCase(); },
    toggleSelectionMode() {
      this.selectionActive = !this.selectionActive;
      this.selectionAnchor = this.selectionActive ? this.cursorIdx : -1;
    },
    exitSelectionMode() { this.selectionActive = false; this.selectionAnchor = -1; },
    deleteLogic() {
      if (this.selectionActive && this.selectionLength > 0) {
        const r = this.selectionRange;
        this.content = this.content.slice(0, r[0]) + this.content.slice(r[1]);
        this.cursorIdx = r[0];
        this.exitSelectionMode();
      } else this.backspace();
    },
    backspace() {
      if (this.cursorIdx > 0) {
        this.content = this.content.slice(0, this.cursorIdx - 1) + this.content.slice(this.cursorIdx);
        this.cursorIdx--;
      }
    },
    insertLogic(text) {
      if (!text) return;
      let startPos = this.cursorIdx;
      if (this.selectionActive && this.selectionLength > 0) {
        const r = this.selectionRange;
        this.content = this.content.slice(0, r[0]) + this.content.slice(r[1]);
        startPos = r[0];
        this.exitSelectionMode();
      }
      const allowed = Math.max(0, this.maxlength - this.content.length);
      const insertText = String(text).slice(0, allowed);
      this.content = this.content.slice(0, startPos) + insertText + this.content.slice(startPos);
      this.cursorIdx = startPos + insertText.length;
    },
    insert(char) { this.insertLogic(char); },
    clear() { this.content = ''; this.cursorIdx = 0; this.exitSelectionMode(); },
    switchLayout(id) {
      if (this.clearConfirmTimer) { clearTimeout(this.clearConfirmTimer); this.clearConfirmTimer = null; }
      this.resetPinyinState();
      this.exitSelectionMode();
      this.currentLayout = id;
      this.$forceUpdate();
    },
    // ===== 中文拼音 / 九键 =====
    resetPinyinState() {
      this.pinyinBuffer = '';
      this.candidateList = [];
      this.predictionList = [];
    },
    handlePinyinInput(char) {
      if (!char) return;
      if (this.currentLayout === '9') {
        const digit = charToT9Digit(String(char).toLowerCase());
        if (digit === '0') return;
        if (this.pinyinBuffer.length < 18) this.pinyinBuffer += digit;
      } else {
        const lower = String(char).toLowerCase();
        if (!/^[a-z]$/.test(lower)) return;
        if (this.pinyinBuffer.length < 24) this.pinyinBuffer += lower;
      }
      this.updateCandidates();
    },
    async refreshDict() {
      const status = await getDictStatus();
      this.dictReady = !!status.ready;
      this.dictBuilding = !!status.building;
      this.dictSource = status.source || '';
      this.dictHint = status.message || '';
      if (status.source && !status.ready && !status.building) {
        this.dictBuilding = true;
        this.$forceUpdate();
        const built = await ensureDictIndex();
        this.dictReady = !!built.ready;
        this.dictBuilding = !!built.building;
        this.dictSource = built.source || this.dictSource;
        this.dictHint = built.message || '';
      }
      this.$forceUpdate();
    },
    retryDict() {
      this.dictReady = false;
      this.dictBuilding = false;
      this.dictHint = '';
      this.$forceUpdate();
      this.refreshDict();
    },
    async updateCandidates() {
      if (!this.pinyinBuffer) { this.candidateList = []; return; }
      const seq = ++this.dictSeq;
      const buffer = this.pinyinBuffer;
      const layout = this.currentLayout;
      const raw = layout === '9'
        ? await lookupT9Async(buffer, 40)
        : await lookupPinyinAsync(buffer, 40);
      if (seq !== this.dictSeq || buffer !== this.pinyinBuffer) { return; }
      const list = [];
      const seen = {};
      for (let i = 0; i < raw.length; i++) {
        const item = raw[i];
        if (!item || !item.text || seen[item.text]) continue;
        seen[item.text] = true;
        list.push({
          word: item.text,
          source: 'local',
          rimeIndex: i,
          consumeLength: item.consume || buffer.length,
          rank: 100 - i
        });
      }
      // 词频只做加权，词库原有顺序仍是基础分
      this.candidateList = rerank(list, buffer);
      this.predictionList = [];
      this.$forceUpdate();
    },
    selectCandidate(candidate) {
      if (!candidate) return;
      const item = typeof candidate === 'string' ? { word: candidate, consumeLength: this.pinyinBuffer.length } : candidate;
      const word = item.word;
      if (!word) return;
      const consume = Math.max(1, Math.min(Number(item.consumeLength) || this.pinyinBuffer.length, this.pinyinBuffer.length || 1));
      this.insertLogic(word);
      recordCommit(word);
      if (this.pinyinBuffer.length > 0) {
        this.pinyinBuffer = this.pinyinBuffer.slice(consume);
        if (this.pinyinBuffer.length > 0) this.updateCandidates();
        else this.showPredictions();
      } else if (item.source === 'predict') {
        // 连着点预测词时继续链式给下一词
        this.showPredictions();
      }
    },
    /** 打完一个词后，把学到的「下一词」放进候选栏 */
    showPredictions() {
      const words = predictNext(5);
      this.pinyinBuffer = '';
      this.candidateList = [];
      this.predictionList = words.map((word) => ({
        word,
        source: 'predict',
        rimeIndex: -1,
        consumeLength: 0,
        rank: 0,
      }));
      this.$forceUpdate();
    },
    onClearLearningTap() {
      if (this.learnConfirm) {
        this.learnConfirm = false;
        if (this.learnConfirmTimer) { clearTimeout(this.learnConfirmTimer); this.learnConfirmTimer = null; }
        clearLearning().catch(function () {});
        this.resetPinyinState();
        this.$forceUpdate();
        return;
      }
      // 第一次点只进入确认态，3 秒内再点一次才真的清除
      this.learnConfirm = true;
      if (this.learnConfirmTimer) { clearTimeout(this.learnConfirmTimer); }
      const self = this;
      this.learnConfirmTimer = setTimeout(function () {
        self.learnConfirm = false;
        self.learnConfirmTimer = null;
        self.$forceUpdate();
      }, 3000);
      this.$forceUpdate();
    },
    handleCNBackspace() {
      if (this.pinyinBuffer.length > 0) {
        this.pinyinBuffer = this.pinyinBuffer.slice(0, -1);
        this.updateCandidates();
      } else this.deleteLogic();
    },
    handleCNSpace() {
      if (this.pinyinBuffer.length > 0 && this.candidates.length > 0) {
        this.selectCandidate(this.candidates[0]);
      } else if (this.pinyinBuffer.length > 0) {
        const raw = this.pinyinBuffer;
        this.resetPinyinState();
        this.insertLogic(raw);
      } else {
        this.insert(' ');
        // 空格之后给「下一词」候选
        if (lastCommitted()) this.showPredictions();
      }
    },
    handleCNEnter() {
      if (this.pinyinBuffer.length > 0) {
        if (this.candidates.length > 0) this.selectCandidate(this.candidates[0]);
        else { const raw = this.pinyinBuffer; this.resetPinyinState(); this.insertLogic(raw); }
      }
      this.insert('\n');
    },
    onCandidateTouch(event, candidate) {
      this._touchDevice = true;
      if (event !== 'up') return;
      this._lastCandAt = Date.now();
      this.selectCandidate(candidate);
    },
    onCandidateTap(event, candidate) {
      if (this._touchDevice) return;
      if (Date.now() - this._lastCandAt < 400) return;
      this.selectCandidate(candidate);
    },
    retryRime() {},
    // ===== 虚拟按键 =====
    isKeyPressed() { return false; },
    onVirtualKeyTouch(event, key, label, action, payload) {
      this._touchDevice = true;
      if (event !== 'down') return;
      const now = Date.now();
      if (this._lastTouchKey === key && now - this._lastTouchAt < 250) return;
      this._lastTouchKey = key;
      this._lastTouchAt = now;
      this.dispatchVirtualKey(action, payload);
    },
    onVirtualKeyClick(key, action, payload) {
      // 触摸设备只认 touchstart，避免延迟到达的 click 造成重复输入
      if (this._touchDevice) return;
      const now = Date.now();
      if (this._lastTouchKey === key && now - this._lastTouchAt < 400) return;
      this.dispatchVirtualKey(action, payload);
    },
    dispatchVirtualKey(action, payload) {
      if (action === 'insert') this.insertLogic(payload);
      else if (action === 'backspace') { this.resetPinyinState(); this.deleteLogic(); }
      else if (action === 'shift') this.toggleShift();
      else if (action === 'pinyin') this.handlePinyinInput(payload);
      else if (action === 'cnBack') this.handleCNBackspace();
      else if (action === 'filter') this.toggleFilter();
      else if (action === 'space') this.handleCNSpace();
      else if (action === 'enter') this.handleCNEnter();
      else if (action === 'reset') this.resetPinyinState();
      else if (action === 'symMode') this.toggleSymMode();
      else if (action === 'generic') this.handleGenericInput(payload);
    },
    handleGenericInput(item) {
      if (!item) return;
      if (item.type === 'back') this.deleteLogic();
      else if (item.type === 'enter') this.insertLogic('\n');
      else this.insertLogic(item.val);
    },
    handleEditAction(item) {
      if (!item) return;
      if (item.action !== 'clear' && this.clearConfirmTimer) {
        clearTimeout(this.clearConfirmTimer);
        this.clearConfirmTimer = null;
        if (this.editRows[0][3]) { this.editRows[0][3].label = 'Clear'; this.editRows[0][3].highlight = false; }
      }
      switch (item.action) {
        case 'select': this.toggleSelectionMode(); break;
        case 'copy':
          if (this.selectionActive) {
            const r = this.selectionRange;
            if (r[0] !== r[1]) { this.clipboard = this.content.substring(r[0], r[1]); this.addToClipboardHistory(this.clipboard); }
          } else { this.clipboard = this.content; this.addToClipboardHistory(this.clipboard); }
          break;
        case 'paste':
          if (this.clipboardHistory.length > 0) this.insertLogic(this.clipboardHistory[0]);
          else if (this.clipboard) this.insertLogic(this.clipboard);
          break;
        case 'clear':
          if (item.label === 'Clear') {
            item.label = '确认清空';
            item.highlight = true;
            const self = this;
            this.clearConfirmTimer = setTimeout(function () {
              item.label = 'Clear';
              item.highlight = false;
              self.clearConfirmTimer = null;
            }, 2000);
          } else {
            this.clear();
            item.label = 'Clear';
            item.highlight = false;
            if (this.clearConfirmTimer) { clearTimeout(this.clearConfirmTimer); this.clearConfirmTimer = null; }
          }
          break;
        case 'up': this.moveCursor('up'); break;
        case 'down': this.moveCursor('down'); break;
        case 'left': this.moveCursor('left'); break;
        case 'right': this.moveCursor('right'); break;
        case 'enter': this.insertLogic('\n'); break;
        case 'start': this.moveCursor('start'); break;
        case 'end': this.moveCursor('end'); break;
        case 'backspace': this.deleteLogic(); break;
        case 'sysKeyboard': break;
        case 'theme': this.toggleTheme(); break;
      }
    },
    // ===== 粘贴板（持久化到 JSON，重启后仍保留） =====
    async loadClipboardHistory() {
      try {
        const raw = await readText(CLIPBOARD_PATH);
        if (!raw || raw.trim().charAt(0) !== '{') return;
        const data = JSON.parse(raw);
        if (typeof data.clipboard === 'string') this.clipboard = data.clipboard;
        if (Array.isArray(data.history)) {
          this.clipboardHistory = data.history.filter((item) => typeof item === 'string' && item).slice(0, this.clipMaxHistory);
        }
        this.$forceUpdate();
      } catch (e) { /* 读取失败时保持空历史 */ }
    },
    async saveClipboardHistory() {
      try {
        await exec(`mkdir -p ${shellQuote(DICT_DIR)}`);
        await writeText(CLIPBOARD_PATH, JSON.stringify({
          clipboard: this.clipboard || '',
          history: this.clipboardHistory || []
        }));
      } catch (e) { /* 忽略写入失败 */ }
    },
    scheduleClipboardSave() {
      if (this.clipSaveTimer) clearTimeout(this.clipSaveTimer);
      const self = this;
      this.clipSaveTimer = setTimeout(function () {
        self.clipSaveTimer = null;
        self.saveClipboardHistory();
      }, 250);
    },
    addToClipboardHistory(text) {
      if (!text) return;
      const idx = this.clipboardHistory.indexOf(text);
      if (idx >= 0) this.clipboardHistory.splice(idx, 1);
      this.clipboardHistory.unshift(text);
      if (this.clipboardHistory.length > this.clipMaxHistory) this.clipboardHistory = this.clipboardHistory.slice(0, this.clipMaxHistory);
      this.scheduleClipboardSave();
    },
    pasteFromHistory(index) { const text = this.clipboardHistory[index]; if (text) this.insertLogic(text); },
    removeClipItem(index) { this.clipboardHistory.splice(index, 1); this.scheduleClipboardSave(); },
    clearClipboardHistory() { this.clipboardHistory = []; this.clipboard = ''; this.scheduleClipboardSave(); },
    clipPreview(text) {
      if (!text) return '';
      const preview = String(text).replace(/\n/g, '↵');
      return preview.length > 60 ? preview.substring(0, 60) + '...' : preview;
    },
    // ===== 扫词占位 =====
    toggleScan() { this.scanSwitchOn = !this.scanSwitchOn; this.scanHint = '当前设备未接入扫词服务'; },
    startMultiLineScan() { this.scanHint = '当前设备未接入扫词服务'; },
    insertScanText() { if (this.scanText) { this.insertLogic(this.scanText); this.scanText = ''; } },
    clearScanText() { this.scanText = ''; this.scanHint = ''; },
    onDictMaskTap() {},
    measureDisplayScroller() {},
    measureCharWidth() {},
    scheduleClickFallback(id, fn) { fn(); },
    clearPendingClickFallbacks() {},
    clearKeyPress() {},
    ensureRimeSessionForLayout() {},
    destroyRimeSession() {},
    closeScan() { this.scanEnabled = false; this.scanning = false; },
    processRimeKey() { return false; },
    applyRimeState() {},
    appendCompositionSegment() {},
    finalizeCompositionSession() {},
    clearCompositionSession() {},
    recordWordFrequency() {},
    buildNextWordPredictions() { return []; },
    normalizePinyinInput(input, allowDigits) {
      if (!input) return '';
      let out = '';
      for (let i = 0; i < input.length; i++) {
        const c = input[i];
        const code = c.charCodeAt(0);
        if (code >= 65 && code <= 90) out += String.fromCharCode(code + 32);
        else if (code >= 97 && code <= 122) out += c;
        else if (allowDigits && code >= 48 && code <= 57) out += c;
      }
      return out;
    }
  }
};

</script>

<style scoped>
.wrapper {
  background-color: #080a0c;
  width: 100%;
  height: 100%; 
  flex-direction: row;
}

.left-panel {
  width: 228px; 
  background-color: #080a0c;
  flex-direction: column;
}
.t-light-leftpanel { background-color: #F2F2F7; }

.display-screen {
  flex: 1;
  margin: 1.2px 6px 6px 6px;
  background-color: #080a0c;
  border-radius: 4.8px;
}
.t-light-displayscreen { background-color: #F2F2F7; }

.display-inner {
  padding: 1.2px 3.6px;
  flex-direction: column;
  min-height: 100%;
}

.display-line {
  min-height: 13.2px;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap; /* 允许换行，防止单行超长文本无法显示 */
}

.char-box {
  height: 13.2px;
  align-items: center;
  justify-content: center;
  min-width: 1px;
  flex-shrink: 0;
}

.char-text {
  color: #e3e3e3;
  font-size: 9.6px;
  font-family: monospace;
}
.t-light-char-text { color: #1c1c1e; }

.marker-text {
  color: #8e918f;
  font-size: 7.2px;
  padding-left: 2.4px;
  padding-right: 2.4px;
}

.bg-select { background-color: #004a77; }
.text-white { color: #ffffff; }

.cursor-caret {
  width: 1px;
  height: 10.8px;
  background-color: #c2e7ff;
  margin-left: 0;
  margin-right: 0;
}

.nav-toolbar { height: 30px; background-color: #080a0c; flex-direction: row; padding: 2.4px; }
.nav-btn { flex: 1; background-color: #232428; margin: 1.2px; border-radius: 7.2px; justify-content: center; align-items: center; }
.nav-icon { color: #e3e3e3; font-size: 8.4px; }
.nav-btn-dim { background-color: rgba(35, 36, 40, 0.45); }
.nav-btn-danger { background-color: #8a3030; }
.t-light-navtb { background-color: #F2F2F7; }
.t-light-navbtn { background-color: #FFFFFF; }
.t-light-navbtn-dim { background-color: rgba(255, 255, 255, 0.65); }
.t-light-navicon { color: #3a3a3c; }
.nav-btn-dim .nav-icon { color: #8e918f; }
.top-bar-container { height: 26.4px; background-color: #d1d4db; flex-direction: row; position: relative; }
.dict-download-mask { position: absolute; top: 0; left: 0; right: 0; bottom: 0; background-color: rgba(0, 0, 0, 0.82); justify-content: center; align-items: center; z-index: 500; }
.dict-download-card { width: 276px; padding: 14.4px; background-color: #1a1b1f; border-radius: 12.6px; align-items: center; }
.dict-download-title { color: #e3e3e3; font-size: 10.8px; font-weight: bold; }
.dict-progress-track { margin-top: 9.6px; width: 240px; height: 6px; border-radius: 3px; background-color: #232428; overflow: hidden; }
.dict-progress-fill { height: 6px; border-radius: 3px; background-color: #004a77; }
.dict-download-hint { margin-top: 8.4px; color: #8e918f; font-size: 7.8px; }
.tabs { flex: 1; flex-direction: row; }
.tab-item { flex: 1; justify-content: center; align-items: center; background-color: #d1d4db; }
.tab-active { background-color: #ffffff; border-radius: 7.2px; }
.tab-text { color: #3c3c43; font-size: 9.6px; }
.tab-text-active { color: #000000; font-weight: bold; }
.candidate-box { position: absolute; top: 0; left: 0; right: 0; bottom: 0; background-color: #d1d4db; flex-direction: row; align-items: center; z-index: 100; }
.pinyin-preview { padding-left: 6px; padding-right: 6px; background-color: #d1d4db; height: 100%; justify-content: center; }
.pinyin-text { color: #000000; font-weight: bold; font-size: 9.6px; }
.candidate-scroll { flex: 1; flex-direction: row; overflow: hidden; align-items: center; padding-left: 3px; height: 100%; }
.candidate-word { height: 26.4px; padding-left: 8.4px; padding-right: 8.4px; background-color: #ffffff; border-radius: 8.4px; margin-right: 2.4px; justify-content: center; align-items: center; } /* 高度与 .top-bar-container 一致：候选气泡吃满整栏，同 tab-item */
.candidate-text { color: #000000; font-size: 10.2px; }
.close-candidate { width: 24px; justify-content: center; align-items: center; background-color: #d1d4db; height: 100%; }
.rime-status-box { position: absolute; top: 0; left: 0; right: 0; bottom: 0; z-index: 100; flex-direction: row; align-items: center; justify-content: center; background-color: #2d2d2d; padding-left: 8px; padding-right: 8px; }
.rime-status-text { color: #f3f4f6; font-size: 8.4px; }
.rime-retry { margin-left: 7.2px; padding-left: 7.2px; padding-right: 7.2px; height: 16.8px; border-radius: 8.4px; align-items: center; justify-content: center; background-color: #004a77; }
.rime-retry-text { color: #c2e7ff; font-size: 7.8px; }
.close-icon { color: #3c3c43; font-size: 12px; }

/* ========== 核心按键间距重构 ========== */
.keys-container { 
  flex: 1; 
  padding: 1px; /* 搭配 margin:1.8px，边缘间距将表现为 3px，非常协调 */
  flex-direction: column; 
}

.keyboard-panel { flex: 1; background-color: #d1d4db; flex-direction: column; padding-left: 2.4px; }
.keys-area { flex: 1; flex-direction: column; }
.flex-row { 
  flex: 1; 
  flex-direction: row; 
  /* 移除 margin-bottom，间距全权交给按键自身的 margin 控制 */
}
.row-padded { padding-left: 9px; padding-right: 9px; }

.key { 
  flex: 1; 
  background-color: #ffffff; 
  border-radius: 7.2px; 
  margin: 1px; 
  justify-content: center; 
  align-items: center; 
}
.key-pressed {
  background-color: #c7c9ce;
  transform: translateY(-1.2px);
  transition-property: transform;
  transition-duration: 55ms;
  transition-timing-function: ease-out;
}
.key:active, .nav-btn:active, .action-btn:active, .tab-item:active {
  transform: translateY(-1.2px);
}

.key-wrapper { 
  flex-direction: column; 
  justify-content: flex-start; 
  /* 移除了导致错乱的 padding: 1px */
}

/* 移除 .key-wrapper .key 的覆盖样式，让内部按键直接继承上方 .key 的 margin: 1.8px */

.w-33 { flex: 1; } .w-20 { flex: 1; } .w-25 { flex: 1; }
.toggle-active { background-color: #004a77; }
.special { background-color: #aeaeb2; }
.special-dark { background-color: #8e8e93; }
.t-light-special-dark { background-color: #aeaeb2; }
.action { background-color: #004a77; }
.space { flex: 4; }
.key-text { color: #000000; font-size: 10.8px; }
.special-text { color: #3c3c43; font-size: 8.4px; }
.action-text { color: #ffffff; font-size: 9.6px; }
.small-text { color: #3c3c43; font-size: 8.4px; }
.t9-key { flex-direction: column; }
.t9-main { font-size: 9.6px; color: #000000; font-weight: bold; }
.t9-sub { font-size: 6px; color: #636366; margin-bottom: -1.2px; }
.edit-key { background-color: #ffffff; }
.edit-highlight { background-color: #d1d4db; }

.action-bar {
  height: 26.4px;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding-left: 6px;
  padding-right: 6px;
  background-color: #080a0c;
}
.t-light-actionbar { background-color: #F2F2F7; }

.action-bar-spacer { flex: 1; justify-content: center; align-items: center; }
.action-count-text { color: #8e918f; font-size: 7.2px; }

.action-btn {
  padding-left: 9.6px;
  padding-right: 9.6px;
  padding-top: 4.8px;
  padding-bottom: 4.8px;
  border-radius: 7.2px;
  justify-content: center;
  align-items: center;
}

.cancel { background-color: transparent; }
.confirm { background-color: transparent; }
.action-btn-text { font-size: 9.6px; color: #e3e3e3; }
.cancel-text { color: #8e918f; }
.confirm-text { color: #c2e7ff; font-weight: bold; }

.candidate-inner {
  flex-direction: row;
  align-items: center;
  padding-left: 3px;
  padding-right: 3px;
  height: 100%;
}

/* ========== 粘贴板样式 ========== */
.clip-area {
  flex-direction: column;
}

.clip-header-row {
  height: 24px;
  min-height: 24px;
  max-height: 24px;
  overflow: hidden; 
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding-left: 7.2px;
  padding-right: 4.8px;
  background-color: #e5e5ea;
}

.clip-header-text {
  color: #8e8e93;
  font-size: 7.8px;
  height: 12px; 
  flex: 1;
  line-height: 12px;
}

.clip-clear-btn {
  width: 33.6px;
  flex-shrink: 0;
  padding-left: 6px;
  padding-right: 6px;
  height: 18px; 
  background-color: rgba(255,69,58,0.12);
  border-radius: 3.6px;
  justify-content: center;
  align-items: center;
}

.clip-clear-text {
  color: #ff453a;
  font-size: 6.6px;
  line-height: 9.6px;
}

.clip-list-scroll {
  flex: 1;
  padding-left: 3.6px;
  padding-right: 3.6px;
  padding-top: 2.4px;
}

.clip-empty-row {
  height: 48px;
  justify-content: center;
  align-items: center;
}

.clip-empty-text {
  color: #8e8e93;
  font-size: 8.4px;
}

.clip-item {
  flex-direction: row;
  align-items: center;
  background-color: #ffffff;
  border-radius: 6px;
  margin-bottom: 3.6px;
  padding-left: 6px;
  padding-right: 2.4px;
  padding-top: 6px;
  padding-bottom: 6px;
}

.clip-item-left {
  flex: 1;
  flex-direction: row;
  align-items: center;
}

.clip-index-text {
  color: #007aff;
  font-size: 8.4px;
  font-weight: bold;
  margin-right: 6px;
  width: 14.4px;
  text-align: center;
}

.clip-item-text {
  flex: 1;
  color: #3c3c43;
  font-size: 8.4px;
  text-overflow: ellipsis;
}

.clip-item-del {
  width: 16.8px;
  height: 16.8px;
  justify-content: center;
  align-items: center;
  border-radius: 8.4px;
  background-color: rgba(255,69,58,0.12);
  margin-left: 3.6px;
}

.clip-del-icon {
  color: #ff453a;
  font-size: 9.6px;
}

.sys-kb-area {
  flex: 1;
  justify-content: center;
  align-items: center;
  padding: 7.2px;
  background-color: #080a0c;
}
.sys-kb-hint { color: #c2e7ff; font-size: 8.4px; margin-bottom: 6px; text-align: center; }
.sys-kb-preview { color: #e3e3e3; font-size: 9.6px; text-align: center; }

/* ========== 扫词样式 ========== */
.scan-area {
  flex-direction: column;
  padding-left: 4.8px;
  padding-right: 4.8px;
  padding-top: 3.6px;
}

.scan-result-scroll {
  flex: 1;
  background-color: #ffffff;
  border-radius: 4.8px;
  padding: 4.8px;
}

.scan-result-text {
  color: #3c3c43;
  font-size: 9.6px;
  line-height: 14.4px;
}

.scan-error-text {
  color: #e5534b;
}

.scan-insert-row {
  flex-direction: row;
  height: 24px;
  min-height: 24px;
  max-height: 24px;
  margin-top: 3.6px;
  margin-bottom: 3.6px;
}

.scan-toggle-btn {
  flex: 1;
  margin-right: 3.6px;
  background-color: #e5e5ea;
  border-radius: 3.6px;
  justify-content: center;
  align-items: center;
}

.scan-toggle-btn-on {
  background-color: #c8e6c9;
}

.scan-toggle-btn:active {
  background-color: #d1d4db;
}

.scan-toggle-text {
  color: #3c3c43;
  font-size: 8.4px;
}

.scan-toggle-btn-on .scan-toggle-text {
  color: #1f9d55;
}

.scan-multiline-btn {
  flex: 1;
  margin-right: 3.6px;
  background-color: #e0ebf5;
  border-radius: 3.6px;
  justify-content: center;
  align-items: center;
}

.scan-multiline-btn:active {
  background-color: #d1e2f0;
}

.scan-multiline-text {
  color: #2f6fb0;
  font-size: 8.4px;
}

.scan-multiline-btn-on {
  background-color: #bcd9f5;
}

.scan-multiline-btn-on .scan-multiline-text {
  color: #1f5fa0;
  font-weight: 600;
}

.scan-insert-btn {
  flex: 1;
  margin-right: 3.6px;
  background-color: #e0f2e3;
  border-radius: 3.6px;
  justify-content: center;
  align-items: center;
}

.scan-insert-btn:active {
  background-color: #c8e6c9;
}

.scan-insert-text {
  color: #1f9d55;
  font-size: 8.4px;
}

.scan-clear-btn {
  width: 48px;
  background-color: #e5e5ea;
  border-radius: 3.6px;
  justify-content: center;
  align-items: center;
}

.scan-clear-btn:active {
  background-color: #d1d4db;
}

.scan-clear-text {
  color: #3c3c43;
  font-size: 7.8px;
}

/* ========== 暗色主题（亮/暗切换） ========== */
.t-dark-panel { background-color: #080a0c; }
.t-dark-topbar { background-color: #080a0c; }
.t-dark-tab { background-color: #080a0c; }
.t-dark-tab-active { background-color: #232428; border-radius: 7.2px; }
.t-dark-tab-text { color: #8e918f; }
.t-dark-tab-text-active { color: #c2e7ff; font-weight: bold; }
.t-dark-cand { background-color: #080a0c; }
.t-dark-cand-word { background-color: #1a1b1f; }
.t-dark-cand-text { color: #e3e3e3; }
.t-dark-close { background-color: #1a1b1f; }
.t-dark-close-icon { color: #8e918f; }
.t-dark-rime-text { color: #e3e3e3; }
.t-dark-keys { background-color: #080a0c; }
.t-dark { background-color: #232428; }
.t-dark-sp { background-color: #1a1b1f; }
.t-dark-key-text { color: #e3e3e3; }
.t-dark-sp-text { color: #8e918f; }
.t-dark-t9-sub { color: #8e918f; }
.t-key-pressed-dark { background-color: #35363b; transform: translateY(-1.2px); transition-property: transform; transition-duration: 55ms; transition-timing-function: ease-out; }
.t-sp-pressed-dark { background-color: #232428; transform: translateY(-1.2px); transition-property: transform; transition-duration: 55ms; transition-timing-function: ease-out; }
.t-dark-action { background-color: #004a77; }
.t-action-pressed-dark { background-color: #003a5e; transform: translateY(-1.2px); transition-property: transform; transition-duration: 55ms; transition-timing-function: ease-out; }
.t-dark-edit { background-color: #232428; }
.t-dark-edit-highlight { background-color: #35363b; }
.t-dark-small-text { color: #e3e3e3; }
.t-dark-clip-head { background-color: #1a1b1f; }
.t-dark-clip-head-text { color: #8e918f; }
.t-dark-clip-item { background-color: #232428; }
.t-dark-clip-text { color: #e3e3e3; }
.t-dark-scan-scroll { background-color: #1a1b1f; }
.t-dark-scan-text { color: #e3e3e3; }
.t-dark-scan-btn { background-color: #232428; }
.t-dark-scan-btn-text { color: #e3e3e3; }
.t-dark-scan-text.scan-error-text { color: #ffd6db; }
.t-dark-scan-btn.scan-multiline-btn-on { background-color: #004a77; }
.t-dark-scan-btn.scan-multiline-btn-on .scan-multiline-text { color: #ffffff; font-weight: 600; }

/* 隐藏测量行：absolute + opacity:0 不占布局；若个别端测不到尺寸，改回 opacity:0.01 + relative + height:13.2px 占位 */
.char-measure-line {
  position: absolute;
  left: 0;
  top: 0;
  font-size: 9.6px;
  font-family: monospace;
  opacity: 0;
  z-index: -1;
}
</style>
