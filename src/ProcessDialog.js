import ProcessDialogMixin from './ProcessDialogMixin'
import { es6ClassToOoJsClass, mixIntoClass } from './utils-oojs-class'

// eslint-disable-next-line jsdoc/require-jsdoc
export default function getProcessDialogClass() {
	/**
	 * Our class that extends {@link OO.ui.ProcessDialog OO.ui.ProcessDialog}, adding a couple of
	 * methods to it. Created by a factory because OOUI windows are loaded only when a window opens
	 * (see {@link openOoUiWindow}).
	 */
	class ProcessDialog extends mixIntoClass(OO.ui.ProcessDialog, ProcessDialogMixin) {}

	es6ClassToOoJsClass(ProcessDialog)

	return ProcessDialog
}
