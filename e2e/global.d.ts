interface CommentAction {
	element?: HTMLElement
	editButton?: { element?: HTMLElement }
	replyButton?: { element?: HTMLElement }
}

interface Comment {
	index: number
	id?: string
	level?: number
	thread?: unknown
	elements?: HTMLElement[]
	actions?: CommentAction
	getText?: () => string
	getParent?: () => Comment | undefined
	reply: () => void
}

interface ConvenientDiscussions {
	tests?: any
	isRunning?: boolean
	comments: Comment[]
	commentForms?: any[]
	sections?: any[]
	settings?: any
	g?: any
}

interface TestConsoleMessage {
	type: string
	text: string
}

declare global {
	interface Window {
		mw: any
		$: any
		convenientDiscussions: ConvenientDiscussions
		cdLocalCommentDisplay?: string
		_testCdPageReady?: boolean
		messageDialogAction?: Promise<string | undefined>
		belowMessageDialogAction?: Promise<string | undefined>
		_testConsoleMessages?: TestConsoleMessage[]
	}
}

export {}
