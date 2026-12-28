package app

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/yetone/alma/desktop-native/internal/api"
)

// A room can start a tool from another client while this window has never
// drawn a conversation. The server denies immediately if nobody is listening.
func TestConnectReceivesRoomApprovalBeforeFirstChat(t *testing.T) {
	const room = "room-1"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case api.HandoffApprovalsWS:
			conn, err := websocket.Accept(w, r, nil)
			if err != nil {
				t.Error(err)
				return
			}
			defer conn.CloseNow()
			frame := []byte(`{"type":"show","request":{"requestId":"req","threadId":"room-1","source":"bash"}}`)
			if err := conn.Write(r.Context(), websocket.MessageText, frame); err != nil {
				t.Error(err)
				return
			}
			<-conn.CloseRead(r.Context()).Done()
		case "/api/handoff/tool-approvals":
			w.Write([]byte("[]"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	a := New()
	a.nw.parent = &App{} // skip unrelated system services
	owner := qwNt.owner
	qwNt.owner = a.nw.parent // don't send a real desktop notification
	defer func() { qwNt.owner = owner }()
	defer a.Close()
	ui := make(chan func(), 32)
	a.post = func(fn func()) { ui <- fn }
	a.Connect(srv.URL)
	deadline := time.After(4 * time.Second)
	for {
		select {
		case fn := <-ui:
			fn()
			if a.msgAnyApproval() {
				if got := a.msgPend.approvals[0]; got.RequestID != "req" || got.ThreadID != room {
					t.Fatalf("unexpected approval: %+v", got)
				}
				return
			}
		case <-deadline:
			t.Fatal("room approval did not arrive before the first chat was opened")
		}
	}
}
